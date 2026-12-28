// Draws the display list of a SwfPlayer into a Canvas2D context, on the CPU, with the rules of the GPU renderer
// (gpu.ts): docs/RENDERING.md has them. The raster is soft.ts: buffers of premultiplied bytes with the sample grid of
// Flash Player (SS x SS samples a device px). One frame:
//   begin  the px of the context under the frame box go into the frame buffer (each px into its samples)
//   draw   the movie at a tick (stage colour, stage clip), or drawList: any display list
//   end    each px is the mean of its samples in bytes; the px go back into the context (straight alpha)
// A fill or a line covers the samples that scan.ts finds and paints them in bytes. An open mask is in the buffer
// (`Samples.masks`). A group (filters, a blend mode, a cached bitmap that changed in parts) draws into a buffer of
// its own, runs its filters and composites in bytes. A 3D object draws flat into a picture and maps it through its
// homography. Only the lines of an edit text come from Canvas2D (`fillText`), as in the GPU renderer.
// Measured against Flash Player frames with the GPU renderer: the same mean difference on the test charts and movies.
import type { ColorTransform, Csm, DocVideo, EditText, FillStyle, LineStyle, Matrix, MorphShape, PathData, Rect, Shape, StaticText } from './format/doc';
import { SPREADS } from './format/shape';
import { BLEND_MODE } from './glsl';
import type { Instance, SwfPlayer } from './play';
import type { SwfMedia } from './library';
import { bitmapMix, bitmapPlace, bitmapRim } from './bitmap';
import { bounds, box, cacheSnap, cxColor, cxMul, cxPath, fadeOf, filterPad, FLASH_GRID as SS, flatBounds, gridMatrix, homBox, homInverse, homMul, homScale, homVisible, invert, isIdentityCx, mul } from './geom';
import { focalPoint, GRADIENT_HALF, gradientMatrix, plainRadial, solidColor } from './gradient';
import { scanFill, type ScanFill } from './scan';
import { SpanRuns } from './spans';
import { lineWidth, penWidth, Stroker } from './stroker';
import { origin, SaffronCache, saffronDraws, type SaffronBitmap } from './saffron';
import {
  BitmapPaint, composite, cover, CxBytes, fillBox, GradientPaint, groupFilters, maskAdd, maskEnd, maskOpen,
  type Paint as SoftPaint, Samples, SolidPaint, TextPaint, warp,
} from './soft';
import { imageBytes, Texels } from './texels';
import {
  eachGlyph, eachMaskFill, eachPath, editLines, endOf, filtersReach, paintOpaque, pxBox, rectPath, scaled, shapeRatio, tablePaths, textOrigin, type Box,
} from './walk';

/** Open masks at most (as the stencil of the GPU renderer holds them). */
const LEVELS = 0x7f;
/** Samples at most in the flat picture of a perspective group. */
const FLAT_PX = 4096 * 4096;
/** Samples at most in the flat picture of a `sharp` perspective group, and the margin (samples) round the frame of the
 *  part of it that the picture holds. */
const SHARP_PX = 8192 * 8192;
const SHARP_PAD = 8 * SS;
/** The margin of the group buffers outside the frame grows in steps of this many samples, up to GM_MAX. A filter
 *  that reaches further than GM_MAX is cut there (as in the GPU renderer). */
const GM_STEP = 16 * SS;
const GM_MAX = 128 * SS;

/** A paint: a fill style, or a picture of straight-alpha texels (`matrix` maps its px to local units). */
type Picture = { type: 'texture'; data: Uint8ClampedArray; w: number; h: number; matrix: Matrix; smooth: boolean };
type Paint = FillStyle | Picture;
type BitmapFill = Extract<Paint, { type: 'bitmap' | 'texture' }>;
type GradientFill = Exclude<Paint, { type: 'solid' | 'bitmap' | 'texture' }>;
/** The context of a canvas of the page or of a worker. */
export type Context2d = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export class SwfRenderer {
  private stroker: Stroker;
  /** The covered samples of fill paths (scan.ts) by path key, linear matrix and parity. */
  private scans = new Map<string, ScanFill>();
  private texels: Texels;
  /** Text bitmaps of advanced anti-aliased text (saffron.ts). */
  private saffrons: SaffronCache<SaffronBitmap>;
  /** Draw advanced anti-aliased text as the Flash Player plugin draws it on an LCD screen (colour fringes): for a
   *  comparison with the frames of the oracle (`swfkit/node/oracle`). Off: grey coverage, the same on every screen. */
  lcdText = false;
  private failed = new Set<string>();
  private edits = new Map<number, { key: string; data: Uint8ClampedArray; w: number; h: number }>();
  /** The bytes of the last frame of each video, by video id. */
  private videos = new Map<number, { frame: VideoFrame; data: Uint8ClampedArray }>();
  /** The frame buffer, the group buffers, the flat pictures and the mapped pictures (by nesting level). */
  private frame = new Samples();
  private groups: Samples[] = [];
  private flats: Samples[] = [];
  private maps: Samples[] = [];
  /** The px of a flat picture (premultiplied colours of soft.ts). */
  private picture = new Int32Array(0);
  /** The buffer that draws go into now, and the open masks in it. */
  private target = this.frame;
  private level = 0;
  /** The frame in device px (the canvas). */
  private cw = 0;
  private ch = 0;
  /** The margin of the group buffers outside the frame (samples, whole px). */
  private gm = 0;
  /** The whole device px origin of the bitmap that text draws into now (a group buffer: its box), for `origin`.
   *  null: the stage. Text in a group bitmap has no LCD colour fringes: Flash Player draws it into a bitmap with
   *  alpha, and draws such text grey (measured). */
  private textBase: readonly [number, number] | null = null;
  /** While `list` finds the span runs of the frame (spans.ts): the fills and lines go there and draw nothing. */
  private dry: SpanRuns | null = null;
  /** The span runs of the frame (one byte a px, spans.ts `float`). `useRuns`: the frame being drawn has them. */
  private runs: Uint8Array | null = null;
  private useRuns = false;
  /** While `draw` draws the movie: root twips to samples. Objects with a bitmap in Flash Player then draw where
   *  Flash Player puts that bitmap (`cacheSnap`). */
  private rootView: Matrix | null = null;
  private solid = new SolidPaint();
  private gradient = new GradientPaint();
  private bitmap = new BitmapPaint();
  private textPaint = new TextPaint();
  private groupCx = new CxBytes();
  /** The frame that `begin` starts covers all its px, so it takes none from the context. */
  private fresh = false;
  /** The px of the frame for `putImageData`. */
  private out: ImageData | null = null;
  private outCanvas = new OffscreenCanvas(1, 1);

  /** `media`: the decoded bitmaps and video streams of the movie. */
  constructor(readonly player: SwfPlayer, readonly media: SwfMedia) {
    this.stroker = new Stroker(player.doc.swfVersion);
    this.saffrons = new SaffronCache(player.doc.swfVersion, (id) => player.font(id), (b) => b, 256);
    this.texels = new Texels(media);
  }

  /** Filter kinds the movie used that this renderer leaves out. */
  get unsupported(): string[] { return [...this.failed]; }

  /**
   * Draws the movie at `tick` into `ctx` (an unscaled context). `view` maps twips to canvas px; `px` is canvas px per
   * stage px (filter sizes). The stage gets the movie's background and clips its content, as an embedded player does.
   */
  draw(ctx: Context2d, tick: number, view: Matrix, px: number) {
    const doc = this.player.doc, st = doc.stage;
    const r = box(view, { xmin: st.x, xmax: st.x + st.width, ymin: st.y, ymax: st.y + st.height });
    // the clip of the stage in whole px, as the GPU renderer has it
    const x0 = Math.max(0, Math.round(r.xmin)), y0 = Math.max(0, Math.round(r.ymin));
    const x1 = Math.min(ctx.canvas.width, Math.round(r.xmax)), y1 = Math.min(ctx.canvas.height, Math.round(r.ymax));
    if (x1 <= x0 || y1 <= y0) return;
    const [cr, cg, cb, ca] = solidColor(cxColor(doc.background), undefined);
    // an opaque stage over every sample of the box: what the context shows now does not count (reading it back is slow)
    const all = Math.ceil(r.xmin * SS - 0.5) <= x0 * SS && Math.ceil(r.ymin * SS - 0.5) <= y0 * SS && Math.ceil(r.xmax * SS - 0.5) >= x1 * SS && Math.ceil(r.ymax * SS - 0.5) >= y1 * SS;
    this.fresh = ca === 255 && all;
    this.begin(ctx, x0, y0, x1 - x0, y1 - y0);
    this.fresh = false;
    fillBox(this.frame, r.xmin * SS, r.ymin * SS, r.xmax * SS, r.ymax * SS, this.solid.set(cr, cg, cb, ca));
    this.rootView = scaled(view, SS);
    this.list(this.player.at(tick), view, px);
    this.rootView = null;
    this.end(ctx);
  }

  /**
   * Draws the children of `inst` (any display list, such as one that a scene builds from library symbols) with the
   * same rules as the movie: depth order, masks, filters, blend modes. No stage, no background.
   */
  drawList(ctx: Context2d, inst: Instance, view: Matrix, px: number) {
    if (!ctx.canvas.width || !ctx.canvas.height) return;
    this.begin(ctx, 0, 0, ctx.canvas.width, ctx.canvas.height);
    this.list(inst, view, px);
    this.end(ctx);
  }

  /** Drops the cached outlines of character `id` (after its shape data or font glyphs changed). */
  invalidate(id: number) {
    for (const k of [...this.scans.keys()]) if (k.startsWith(`${id}:`) || k.startsWith(`f${id}:`) || k === `e${id}`) this.scans.delete(k);
    this.edits.delete(id);
    const ch = this.player.char(id);
    this.dropSaffrons((k) => ch?.kind === 'font' || k.startsWith(`${id}|`));
  }

  private dropSaffrons(drop: (key: string) => boolean) {
    this.saffrons.drop(drop);
    for (const k of [...this.scans.keys()]) if (k.startsWith('s')) this.scans.delete(k);
  }

  /** Starts a frame in box x, y, w, h (device px) of `ctx`: its px go into the frame buffer. */
  private begin(ctx: Context2d, x: number, y: number, w: number, h: number) {
    if (this.scans.size > 20000) this.scans.clear();
    if (this.saffrons.size > 256) this.dropSaffrons(() => true);
    this.cw = ctx.canvas.width;
    this.ch = ctx.canvas.height;
    this.frame.reset(x, y, w, h);
    if (!this.fresh) this.frame.load(ctx.getImageData(x, y, w, h).data);
    this.target = this.frame;
    this.level = 0;
    this.textBase = null;
  }

  /** Ends the frame: the px of the frame buffer replace the px of its box in `ctx` (inside the clip of `ctx`). */
  private end(ctx: Context2d) {
    const f = this.frame;
    if (!this.out || this.out.width !== f.w || this.out.height !== f.h) this.out = new ImageData(f.w, f.h);
    f.straight(this.out.data);
    const cv = this.outCanvas;
    if (cv.width < f.w || cv.height < f.h) { cv.width = Math.max(cv.width, f.w); cv.height = Math.max(cv.height, f.h); }
    cv.getContext('2d')!.putImageData(this.out, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.beginPath();
    ctx.rect(f.x, f.y, f.w, f.h);
    ctx.clip();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(cv, 0, 0, f.w, f.h, f.x, f.y, f.w, f.h);
    ctx.restore();
  }

  /** Draws the children of `inst` under `view` (twips to device px; `px`: device px a stage px) into the frame. */
  private list(inst: Instance, view: Matrix, px: number) {
    const sp = px * SS;
    this.room(filtersReach(inst, sp));
    const m = scaled(view, SS);
    const runs = tablePaths(this.player, inst, undefined);
    if (runs) this.spanRuns(inst, m, sp);
    this.useRuns = runs;
    this.children(inst, m, undefined, sp, 0);
    this.useRuns = false;
  }

  /** Finds the span runs of the display list under `inst` (spans.ts) into `runs`: the fills and lines in paint order,
   *  without drawing. Masks, groups and perspective groups are left out. */
  private spanRuns(inst: Instance, m: Matrix, px: number) {
    const runs = new SpanRuns(this.cw, this.ch, SS);
    this.dry = runs;
    this.children(inst, m, undefined, px, 0);
    this.dry = null;
    this.runs = runs.float();
  }

  /** Makes the margin of the group buffers at least `need` samples (to GM_MAX). The margin only grows, as in the GPU
   *  renderer. */
  private room(need: number) {
    this.gm = Math.max(this.gm, Math.min(GM_MAX, Math.ceil(need / GM_STEP) * GM_STEP));
  }

  // ------------------------------------------------------------ display list

  private children(inst: Instance, m: Matrix, cx: ColorTransform | undefined, px: number, nest: number) {
    const list = [...inst.children.values()].sort((a, b) => a.depth - b.depth);
    const open: number[] = [];
    for (const c of list) {
      while (open.length && c.depth > open[open.length - 1]!) { this.popMask(); open.pop(); }
      if (c.clip !== undefined) {
        this.pushMask(c, gridMatrix(mul(m, c.matrix), 1));
        open.push(c.clip);
        continue;
      }
      if (!c.visible) continue;
      const ccx = cxMul(cx, c.cx);
      if (c.persp) { this.perspGroup(c, m, ccx, nest); continue; }
      const raw = mul(m, c.matrix);
      const cache = this.rootView ? c.cache : undefined;
      const cm = cache ? cacheSnap(raw, cache.dx, cache.dy, this.rootView!, SS) : gridMatrix(raw, 1);
      // the parts of the bitmap that Flash Player drew again later, each at the part of a px of its own tick
      const patches = cache?.patches?.map((p) => ({ m: cacheSnap(raw, cache.dx - p.dx, cache.dy - p.dy, this.rootView!, SS), box: p.box })) ?? [];
      const moved = patches.some((p) => p.m.tx !== cm.tx || p.m.ty !== cm.ty);
      // a layer without a colour transform is its content drawn in place: no group, so no rounding of a group buffer
      const blend = c.blend !== undefined && c.blend in BLEND_MODE && (c.blend !== 'layer' || !!ccx);
      if (c.filters?.length || blend || moved) this.group(c, cm, ccx, px, nest, moved ? patches : []);
      else this.content(c.char, c, cm, ccx, px, nest);
    }
    while (open.length) { this.popMask(); open.pop(); }
  }

  /** Draws character `char` (`inst` holds its playhead and ratio; null for a button state). */
  private content(char: number, inst: Instance | null, m: Matrix, cx: ColorTransform | undefined, px: number, nest: number) {
    const ch = this.player.char(char);
    if (!ch) return;
    switch (ch.kind) {
      case 'shape': case 'morph': this.shape(ch, m, cx, shapeRatio(ch, inst), px); break;
      case 'text': this.text(ch, m, cx); break;
      case 'edittext': this.edit(ch, m, cx); break;
      case 'video': this.video(ch, inst, m, cx); break;
      case 'sprite': case 'button': this.children(inst ?? this.player.still(char), m, cx, px, nest); break;
      default: break;
    }
  }

  private shape(s: Shape | MorphShape, m: Matrix, cx: ColorTransform | undefined, r: number, px: number) {
    eachPath(
      s, r,
      (f, k, d) => this.fillPath(`${s.id}:${k}`, () => [d.path, endOf(s, k)], m, r, f, cx),
      (l, k) => this.stroke(s, k, l, m, r, cx, px),
    );
  }

  private text(t: StaticText, m: Matrix, cx: ColorTransform | undefined) {
    if (t.csm && saffronDraws(t, scaled(m, 1 / SS))) { this.saffron(t, t.csm, m, cx); return; }
    eachGlyph(this.player, t, m, 1, (font, g, gm, run) => this.fillPath(`f${font.id}:${g}`, () => [font.glyphs[g] ?? []], gm, 0, { type: 'solid', color: run.color }, cx));
  }

  /** Advanced anti-aliased text (CSMTextSettings): its text bitmap (saffron.ts) on the device px grid. Each px blends
   *  in bytes as Flash Player blends text (`textByte`), with the density of each channel (LCD text, `lcdText`, has its
   *  own density in each channel). */
  private saffron(t: StaticText, csm: Csm, ms: Matrix, cx: ColorTransform | undefined) {
    const m = scaled(ms, 1 / SS);
    const b = this.saffrons.get(t, csm, m, cx, this.lcdText && this.textBase === null);
    if (!b) return;
    const [ox, oy] = origin(t, m, this.textBase ?? [0, 0], this.saffrons.version);
    const rect: Box = [b.x, b.y, b.x + b.w, b.y + b.h];
    const dm: Matrix = { a: SS, b: 0, c: 0, d: SS, tx: ox * SS, ty: oy * SS };
    const sc = this.scan(`s${t.id}:${rect.join(',')}`, () => [rectPath(rect)], dm, 0);
    if (this.dry) { this.dry.layer(sc.rects, dm.tx, dm.ty, false); return; }
    const p = this.textPaint;
    p.data = b.data;
    p.dens = b.density;
    p.w = b.w;
    p.h = b.h;
    p.x = ox + b.x;
    p.y = oy + b.y;
    cover(this.target, sc.rects, dm.tx, dm.ty, this.level, p);
  }

  /** An edit text: its lines drawn with Canvas2D at the device scale, as a picture (as the GPU renderer draws it). */
  private edit(t: EditText, m: Matrix, cx: ColorTransform | undefined) {
    const b = t.bounds, k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    const w = Math.min(4096, Math.ceil((b.xmax - b.xmin) * k)), h = Math.min(4096, Math.ceil((b.ymax - b.ymin) * k));
    if (w <= 0 || h <= 0) return;
    const key = `${w}x${h}|${k}|${JSON.stringify(cx ?? null)}`;
    let e = this.edits.get(t.id);
    if (e?.key !== key) {
      const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
      const [r, g, bl, a] = cxColor(t.color ?? [0, 0, 0, 255], cx);
      c.setTransform(k, 0, 0, k, -b.xmin * k, -b.ymin * k);
      c.fillStyle = `rgba(${r},${g},${bl},${a / 255})`;
      editLines(c, t, this.player);
      e = { key, data: c.getImageData(0, 0, w, h).data, w, h };
      this.edits.set(t.id, e);
    }
    const rect: Box = [b.xmin, b.ymin, b.xmax, b.ymax];
    const paint: Picture = { type: 'texture', data: e.data, w, h, matrix: { a: 1 / k, b: 0, c: 0, d: 1 / k, tx: b.xmin, ty: b.ymin }, smooth: true };
    this.fillPath(`e${t.id}`, () => [rectPath(rect)], m, 0, paint, undefined);
  }

  /** An embedded video: the decoded frame of its place ratio (video.ts) on its rectangle, 20 twips a video px. */
  private video(v: DocVideo, inst: Instance | null, m: Matrix, cx: ColorTransform | undefined) {
    const f = this.media.videos.get(v.id)?.at(inst?.ratio ?? 0);
    if (!f) return;
    const w = f.displayWidth, h = f.displayHeight;
    let e = this.videos.get(v.id);
    if (e?.frame !== f) {
      e = { frame: f, data: imageBytes(f, w, h) };
      this.videos.set(v.id, e);
    }
    const rect: Box = [0, 0, v.width * 20, v.height * 20];
    const paint: Picture = { type: 'texture', data: e.data, w, h, matrix: { a: (v.width * 20) / w, b: 0, c: 0, d: (v.height * 20) / h, tx: 0, ty: 0 }, smooth: v.smoothing };
    this.fillPath(`v${v.id}`, () => [rectPath(rect)], m, 0, paint, cx);
  }

  // ------------------------------------------------------------ fills and lines

  /** A fill path (`key` names it; `path` gives its outline and morph end) under `m` (twips to samples, translation in
   *  whole samples): the samples that Flash Player covers (`scan`), painted in bytes. */
  private fillPath(key: string, path: () => [PathData, PathData?], m: Matrix, r: number, p: Paint, cx: ColorTransform | undefined) {
    const c = p.type === 'solid' ? solidColor(p.color, cx) : undefined;
    if (c && c[3] === 0) return;
    const s = this.scan(key, path, m, r);
    if (!s.rects.length) return;
    if (this.dry) {
      this.dry.layer(s.rects, m.tx, m.ty, c ? c[3] === 255 : paintOpaque(this.player, p, cx));
      if (p.type === 'bitmap' && cxPath(this.player.char(p.bitmap), cx) === 1) this.dry.need(s.box[1] + m.ty, s.box[3] + m.ty);
      return;
    }
    const paint = c ? this.solid.set(c[0], c[1], c[2], c[3]) : this.paint(p, m, cx);
    if (paint) cover(this.target, s.rects, m.tx, m.ty, this.level, paint);
  }

  /** The covered samples of a fill path (scan.ts) under the linear part of `m` and the parity of its x translation
   *  (the plugin rounds a half to the even column of the frame), cached. */
  private scan(key: string, path: () => [PathData, PathData?], m: Matrix, r: number): ScanFill {
    const odd = Math.abs(m.tx) % 2;
    const k = `${key}|${m.a}|${m.b}|${m.c}|${m.d}|${r}|${odd}`;
    let e = this.scans.get(k);
    if (!e) {
      const [a, b] = path();
      e = scanFill(a, b, r, m.a, m.b, m.c, m.d, this.stroker.edges.wide, odd);
      this.scans.set(k, e);
    }
    return e;
  }

  /** A line as the stroker of Flash Player draws it (stroker.ts): at least 1 device px wide, and a no-scale width
   *  in stage px. Its outline covers each sample once. A line with a gradient fill takes the gradient as a fill of
   *  its outline does. */
  private stroke(s: Shape | MorphShape, k: number, l: LineStyle, m: Matrix, r: number, cx: ColorTransform | undefined, px: number) {
    const grad = l.fill && l.fill.type !== 'solid' && l.fill.type !== 'bitmap' ? l.fill : undefined;
    const c = solidColor(l.color, cx);
    if (!grad && c[3] === 0) return;
    const w = lineWidth(l, m, px);
    const st = this.stroker;
    st.edges.clear();
    const pen = this.player.pen;
    st.stroke(s.paths[k]!.path, endOf(s, k), r, m, penWidth(w, l.pixelHinting, m, pen), l, pen);
    const f = st.edges.fill(true);
    if (!f.rects.length) return;
    if (this.dry) { this.dry.layer(f.rects, 0, 0, !grad && c[3] === 255); return; }
    const paint = grad ? this.paint(grad, m, cx) : this.solid.set(c[0], c[1], c[2], c[3]);
    if (paint) cover(this.target, f.rects, 0, 0, this.level, paint);
  }

  /** The soft.ts paint of `p` under `m` (local units to frame samples) and `cx`; null when it paints nothing. */
  private paint(p: Paint, m: Matrix, cx: ColorTransform | undefined): SoftPaint | null {
    if (p.type === 'solid') { const c = solidColor(p.color, cx); return this.solid.set(c[0], c[1], c[2], c[3]); }
    if (p.type === 'bitmap' || p.type === 'texture') return this.paintBitmap(p, m, cx);
    return this.paintGradient(p, m, cx);
  }

  /** A bitmap fill as Flash Player samples it (bitmap.ts), or a picture sampled at the px centre. */
  private paintBitmap(p: BitmapFill, m: Matrix, cx: ColorTransform | undefined): SoftPaint | null {
    const raw = invert(mul(m, p.matrix));
    const base = p.type === 'texture' ? p : this.texels.bitmap(p.bitmap, 0);
    if (!base || !raw) return null;
    const u = this.bitmap;
    const place = p.type === 'bitmap' ? bitmapPlace(raw, SS, base.w, base.h, p.smooth) : null;
    const t = p.type === 'bitmap' && place!.level > 0 ? this.texels.bitmap(p.bitmap, place!.level)! : base;
    u.data = t.data;
    u.w = t.w;
    u.h = t.h;
    // the levels of a bitmap are premultiplied, a picture has straight alpha
    u.pm = p.type === 'bitmap';
    u.repeat = p.type === 'bitmap' && p.repeat;
    u.edge = p.type === 'bitmap' && !p.repeat;
    u.smoothing = place ? place.smooth : p.smooth;
    u.mixing = place ? (bitmapMix(place.inv, p.type === 'bitmap' && p.repeat) === 'xy' ? 1 : 2) : 0;
    if (place) { u.steps.set(place.steps); u.start.set(place.start); }
    u.ia = raw.a; u.ib = raw.b; u.ic = raw.c; u.id = raw.d; u.itx = raw.tx; u.ity = raw.ty;
    u.cx.set(cx);
    u.fade = fadeOf(cx);
    const b = p.type === 'bitmap' ? this.player.char(p.bitmap) : undefined;
    // the fill has alpha unless the bitmap is opaque and the transform cannot lower alpha: a factor of 256/256 or
    // more and no add below 0
    const hasAlpha = b?.kind !== 'bitmap' || b.opaque !== true || (cx !== undefined && (Math.round(cx.am * 256) < 256 || cx.aa < 0));
    u.rim = p.type === 'bitmap' && place && place.smooth && !p.repeat ? bitmapRim(place.steps, hasAlpha, () => this.texels.clearRim(p.bitmap)) : 0;
    u.cxf = cxPath(b, cx);
    // the table path needs the runs of the frame: they are known in the frame buffer only
    u.runs = p.type === 'bitmap' && u.cxf === 1 && this.useRuns && this.target === this.frame ? this.runs : null;
    u.runsW = this.cw;
    return u;
  }

  /** A gradient fill: its ramp under `cx` (gradient.ts) and the map from frame samples to the gradient square. */
  private paintGradient(p: GradientFill, m: Matrix, cx: ColorTransform | undefined): SoftPaint {
    const inv = invert(mul(m, gradientMatrix(p.matrix, p.spread)));
    if (!inv || !p.stops.length) {
      const c = solidColor(p.stops[p.stops.length - 1]?.color ?? [0, 0, 0, 0], cx);
      return this.solid.set(c[0], c[1], c[2], c[3]);
    }
    const u = this.gradient, focal = p.type === 'focal' ? p.focal : 0, k = 1 / GRADIENT_HALF;
    u.kind = p.type === 'linear' ? 1 : plainRadial(p.type, p.spread, focal) ? 2 : 3;
    u.ramp = this.texels.ramp(p.stops, p.linearRgb, cx);
    u.spread = SPREADS.indexOf(p.spread);
    u.focal = focalPoint(focal);
    u.ia = inv.a * k; u.ib = inv.b * k; u.ic = inv.c * k; u.id = inv.d * k; u.itx = inv.tx * k; u.ity = inv.ty * k;
    return u;
  }

  // ------------------------------------------------------------ masks

  /** Opens a mask: draws change only the samples inside the union of its fills (each the samples that it covers) and
   *  inside the masks that are open. */
  private pushMask(inst: Instance, m: Matrix) {
    if (this.dry) return;
    const n = this.level + 1;
    if (n > LEVELS) throw new Error(`swf draw: more than ${LEVELS} nested masks`);
    const up = (key: string, path: () => [PathData, PathData?], gm: Matrix, r: number) => {
      const s = this.scan(key, path, gm, r);
      if (s.rects.length) maskAdd(this.target, s.rects, gm.tx, gm.ty, n);
    };
    maskOpen(this.target, n);
    eachMaskFill(
      this.player, inst, m, inst.char, 1,
      (s, k, gm, r) => up(`${s.id}:${k}`, () => [s.paths[k]!.path, endOf(s, k)], gm, r),
      (font, g, gm) => up(`f${font.id}:${g}`, () => [font.glyphs[g] ?? []], gm, 0),
    );
    maskEnd(this.target, n);
    this.level = n;
  }

  /** Closes the innermost mask. */
  private popMask() {
    if (this.dry) return;
    this.level--;
  }

  // ------------------------------------------------------------ groups and filters

  /** An object with filters or a blend mode: drawn alone into a group buffer, filtered inside its box, then
   *  composited with its colour transform and blend mode under the open masks. The box can continue into the margin
   *  outside the frame. `patches`: the parts of its cached bitmap that Flash Player drew again at another place, drawn
   *  again over the group in order. */
  private group(c: Instance, m: Matrix, cx: ColorTransform | undefined, px: number, nest: number, patches: readonly { m: Matrix; box: Rect }[]) {
    if (this.dry) return;
    const b = bounds(this.player, c.char, c, m, px, SS);
    if (!b) return;
    const gm = this.gm, gb = pxBox(b, filterPad(c.filters, px, SS), [-gm, -gm, this.cw * SS + gm, this.ch * SS + gm]);
    if (!gb) return;
    const [x0, y0, x1, y1] = gb;
    const g = (this.groups[nest] ??= new Samples());
    g.reset(x0 / SS, y0 / SS, (x1 - x0) / SS, (y1 - y0) / SS);
    const parent = this.target, level = this.level, base = this.textBase;
    this.target = g;
    this.level = 0;
    this.textBase = textOrigin(this.player, c, m, px, b);
    this.content(c.char, c, m, undefined, px, nest + 1);
    for (const p of patches) {
      // the box of the part in whole px (frame samples), cut to the group box: cleared, then drawn again inside it
      const pb = pxBox(box(p.m, p.box), 0, gb);
      if (!pb) continue;
      g.clear(...pb);
      g.clip(...pb);
      this.content(c.char, c, p.m, undefined, px, nest + 1);
    }
    g.clip(x0, y0, x1, y1);
    this.target = parent;
    this.level = level;
    this.textBase = base;
    if (c.filters?.length) groupFilters(g, c.filters, px / SS, this.failed);
    this.composite(c, g, x0, y0, x1, y1, cx);
  }

  /** Composites buffer `src` inside box x0..x1, y0..y1 (frame samples) onto the target with the colour transform and
   *  blend mode of `c`, under the open masks. */
  private composite(c: Instance, src: Samples, x0: number, y0: number, x1: number, y1: number, cx: ColorTransform | undefined) {
    const mode = c.blend !== undefined ? BLEND_MODE[c.blend] ?? 0 : 0, fade = fadeOf(cx);
    composite(this.target, src, x0, y0, x1, y1, this.level, mode, fade, !fade && !isIdentityCx(cx) ? this.groupCx.set(cx) : null);
  }

  /** An object with a perspective, under parent matrix `m` (twips to frame samples): drawn flat, its filters run on
   *  the flat picture, then mapped through its homography and composited as a group. The flat picture has the device
   *  scale of the stage, as Flash Player draws a 3D object into a bitmap before it maps it: the box of the object in
   *  whole px and 2 px more on each side, with a margin for its filters. A `sharp` object: the picture holds only the
   *  part of the object that shows in the frame, at the largest scale of its homography there (at most SHARP_PX
   *  samples). */
  private perspGroup(c: Instance, m: Matrix, cx: ColorTransform | undefined, nest: number) {
    if (this.dry) return;
    const h = homMul(m, c.persp!);
    const sw = this.cw * SS, sh = this.ch * SS;
    const all = flatBounds(this.player, c);
    const lb = all && c.sharp ? homVisible(h, all, sw, sh, SHARP_PAD) : all;
    if (!lb) return;
    const db = homBox(h, lb);
    if (!db) return;
    const x0 = Math.max(Math.floor(db.xmin), 0), y0 = Math.max(Math.floor(db.ymin), 0);
    const x1 = Math.min(Math.ceil(db.xmax), sw), y1 = Math.min(Math.ceil(db.ymax), sh);
    const bw = lb.xmax - lb.xmin, bh = lb.ymax - lb.ymin;
    if (x1 <= x0 || y1 <= y0 || bw <= 0 || bh <= 0) return;
    // the picture px are SS x SS samples: the edge and the margin are whole picture px
    const up = (v: number) => Math.ceil(v / SS) * SS;
    const edge = 2 * SS;
    // at most FLAT_PX samples. The scale of the stage, not of the parent (a pure scale of twips to samples); inside
    // another flat picture: the scale of that picture
    const sm = this.rootView ?? m;
    const s = c.sharp
      ? Math.min(homScale(h, lb), Math.sqrt(SHARP_PX / (bw * bh)))
      : Math.min(Math.sqrt(Math.abs(sm.a * sm.d - sm.b * sm.c)), Math.sqrt(FLAT_PX / (bw * bh)));
    if (!(s > 0)) return;
    // the picture starts on a whole picture px, so the points of its fills go to the same samples as in Flash Player
    const ox = Math.floor((lb.xmin * s) / SS) * SS, oy = Math.floor((lb.ymin * s) / SS) * SS;
    const fw = up(lb.xmax * s - ox) + 2 * edge, fh = up(lb.ymax * s - oy) + 2 * edge;
    const margin = up(filterPad(c.filters, s * 20, SS) + 2 * SS);
    // frame samples -> local twips -> picture px
    const hi = homInverse(h);
    if (!hi) return;
    const inv = homMul({ a: s / SS, b: 0, c: 0, d: s / SS, tx: (edge - ox) / SS, ty: (edge - oy) / SS }, hi);
    // the flat picture: picture px (0, 0) is px (0, 0) of the buffer frame, with the margin around it
    const f = (this.flats[nest] ??= new Samples());
    f.reset(-margin / SS, -margin / SS, (fw + 2 * margin) / SS, (fh + 2 * margin) / SS);
    const parent = this.target, level = this.level, rootView = this.rootView;
    this.target = f;
    this.level = 0;
    // the objects of the flat picture are not in frame px: no bitmap places
    this.rootView = null;
    this.content(c.char, c, { a: s, b: 0, c: 0, d: s, tx: edge - ox, ty: edge - oy }, undefined, s * 20, nest + 1);
    this.rootView = rootView;
    this.target = parent;
    this.level = level;
    if (c.filters?.length) groupFilters(f, c.filters, (s * 20) / SS, this.failed);
    // the picture: each px the mean of its samples in bytes
    const pw = fw / SS, ph = fh / SS, mp = margin / SS;
    if (this.picture.length < pw * ph) this.picture = new Int32Array(pw * ph);
    const pic = this.picture;
    for (let Y = 0; Y < ph; Y++) for (let X = 0; X < pw; X++) pic[Y * pw + X] = f.mean((Y + mp) * f.w + X + mp);
    const a = (this.maps[nest] ??= new Samples());
    a.reset(Math.floor(x0 / SS), Math.floor(y0 / SS), Math.ceil(x1 / SS) - Math.floor(x0 / SS), Math.ceil(y1 / SS) - Math.floor(y0 / SS));
    warp(a, pic, pw, ph, inv, x0, y0, x1, y1);
    this.composite(c, a, x0, y0, x1, y1, cx);
  }
}
