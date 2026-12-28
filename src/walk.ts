// The parts of the display list walk that both renderers (draw.ts, gpu.ts) share: the paths of a shape, the glyphs of
// a static text, the fills of a mask, the lines of an edit text, the reach of filters and the text origin of a group.
import type { ColorTransform, DrawPath, EditText, FillStyle, Font, LineStyle, Matrix, MorphShape, PathData, Rect, Shape, StaticText, TextRun } from './format/doc';
import { filterRect } from './filter';
import { bounds, cxMul, cxPath, filterPad, FLASH_GRID as SS, gridMatrix, lerpFill, lerpLine, mul } from './geom';
import type { Instance, SwfPlayer } from './play';

/** A box in local units: xmin, ymin, xmax, ymax. */
export type Box = [number, number, number, number];

/** `m` times `k`, translation and all. */
export const scaled = (m: Matrix, k: number): Matrix => ({ a: m.a * k, b: m.b * k, c: m.c * k, d: m.d * k, tx: m.tx * k, ty: m.ty * k });

/** The morph end of path `k` (none for a shape). */
export const endOf = (s: Shape | MorphShape, k: number): PathData | undefined => (s.kind === 'morph' ? s.paths[k]!.end : undefined);

/** A rectangle as a closed path. */
export const rectPath = (b: Box): PathData => [0, b[0], b[1], 1, b[2], b[1], 1, b[2], b[3], 1, b[0], b[3], 1, b[0], b[1]];

/** Box `r` (samples) grown by `pad` and out to whole px (SS samples), cut to `lim`; null when that is empty. A filter
 *  works on the px of its group. */
export function pxBox(r: Rect, pad: number, lim: Box): Box | null {
  const x0 = Math.max(Math.floor((r.xmin - pad) / SS) * SS, lim[0]), y0 = Math.max(Math.floor((r.ymin - pad) / SS) * SS, lim[1]);
  const x1 = Math.min(Math.ceil((r.xmax + pad) / SS) * SS, lim[2]), y1 = Math.min(Math.ceil((r.ymax + pad) / SS) * SS, lim[3]);
  return x1 <= x0 || y1 <= y0 ? null : [x0, y0, x1, y1];
}

/** True when a bitmap fill under `inst` takes the float and table paths of the plugin (`cxPath` 1). */
export function tablePaths(player: SwfPlayer, inst: Instance, cx: ColorTransform | undefined): boolean {
  for (const c of inst.children.values()) {
    if (c.clip !== undefined || !c.visible) continue;
    const ccx = cxMul(cx, c.cx), ch = player.char(c.char);
    if (ch?.kind === 'shape' || ch?.kind === 'morph') {
      for (const f of ch.fills) {
        const s = 'start' in f ? f.start : f;
        if (s.type === 'bitmap' && cxPath(player.char(s.bitmap), ccx) === 1) return true;
      }
    } else if ((ch?.kind === 'sprite' || ch?.kind === 'button') && tablePaths(player, c, ccx)) return true;
  }
  return false;
}

/** How far the filters of the display list under `inst` reach (samples; `px`: samples per stage px): the pads of
 *  nested filtered objects add up. */
export function filtersReach(inst: Instance, px: number): number {
  let r = 0;
  for (const c of inst.children.values()) {
    const own = c.filters?.length ? filterPad(c.filters, px, SS) + SS : 0;
    const sub = c.children.size ? filtersReach(c, px) : 0;
    if (own + sub > r) r = own + sub;
  }
  return r;
}

/** The whole device px origin of the bitmap of group `c` under `m` (`b`: its box), where its text rounds (as
 *  Flash Player does it): (translation + box) >> 2 in samples, with the box without the translation in whole px and
 *  grown by the filter rect. */
export function textOrigin(player: SwfPlayer, c: Instance, m: Matrix, px: number, b: Rect): [number, number] {
  const rp = filterRect(c.filters, px / SS), lb = bounds(player, c.char, c, { ...m, tx: 0, ty: 0 }, px, SS) ?? b;
  return [Math.floor((Math.round(m.tx) + (Math.floor(lb.xmin / SS) - rp) * SS) / SS), Math.floor((Math.round(m.ty) + (Math.floor(lb.ymin / SS) - rp) * SS) / SS)];
}

/** True when paint `p` under colour transform `cx` has alpha 255 in every px. A texture is never opaque. */
export function paintOpaque(player: SwfPlayer, p: FillStyle | { type: 'texture' }, cx: ColorTransform | undefined): boolean {
  if (cx && 255 * cx.am + cx.aa < 255) return false;
  if (p.type === 'solid') return p.color[3] === 255;
  if (p.type === 'texture') return false;
  if (p.type === 'bitmap') { const b = player.char(p.bitmap); return b?.kind === 'bitmap' && b.opaque === true; }
  return p.stops.every((s) => s.color[3] === 255);
}

/** The morph ratio (0..1) of instance `inst` of shape `s`; 0 for a shape. */
export function shapeRatio(s: Shape | MorphShape, inst: Instance | null): number {
  return s.kind === 'morph' ? (inst?.ratio ?? 0) / 65535 : 0;
}

/** The paths of shape `s` at morph ratio `r`, in order: `fill` gets each fill path `k` with its style, `line` each
 *  line path. A path without a style is left out. */
export function eachPath(s: Shape | MorphShape, r: number, fill: (f: FillStyle, k: number, d: DrawPath) => void, line: (l: LineStyle, k: number) => void) {
  s.paths.forEach((d: DrawPath, k) => {
    if (d.kind === 'fill') {
      const f = s.kind === 'morph' ? lerpFill(s.fills[d.style]!.start, s.fills[d.style]!.end, r) : s.fills[d.style];
      if (f) fill(f, k, d);
    } else {
      const l = s.kind === 'morph' ? lerpLine(s.lines[d.style]!.start, s.lines[d.style]!.end, r) : s.lines[d.style];
      if (l) line(l, k);
    }
  });
}

/** The glyphs of static text `t` under `m`: `fn` gets the font, the glyph index, the matrix of the glyph (translation
 *  on a grid of `steps` a unit of `m`) and the run of each glyph. */
export function eachGlyph(player: SwfPlayer, t: StaticText, m: Matrix, steps: number, fn: (font: Font, g: number, gm: Matrix, run: TextRun) => void) {
  const tm = gridMatrix(mul(m, t.matrix), steps);
  for (const run of t.runs) {
    const font = player.font(run.font);
    if (!font) continue;
    const s = run.height / font.em;
    let x = run.x;
    for (const [g, adv] of run.glyphs) {
      fn(font, g, gridMatrix(mul(tm, { a: s, b: 0, c: 0, d: s, tx: x, ty: run.y }), steps), run);
      x += adv;
    }
  }
}

/** The fills of mask object `char` under `m` (`inst` holds its ratio and children; null for a button state): shapes,
 *  morphs, the glyphs of static text, and the children of sprites and buttons that are not masks. `path` gets each
 *  fill path `k` of a shape with its matrix and morph ratio, `glyph` each glyph. A translation is on a grid of `steps`
 *  a unit of `m`. */
export function eachMaskFill(
  player: SwfPlayer, inst: Instance | null, m: Matrix, char: number, steps: number,
  path: (s: Shape | MorphShape, k: number, m: Matrix, r: number) => void, glyph: (font: Font, g: number, gm: Matrix) => void,
) {
  const ch = player.char(char);
  if (!ch) return;
  if (ch.kind === 'shape' || ch.kind === 'morph') {
    const r = shapeRatio(ch, inst);
    ch.paths.forEach((d, k) => { if (d.kind === 'fill') path(ch, k, m, r); });
  } else if (ch.kind === 'text') {
    eachGlyph(player, ch, m, steps, glyph);
  } else if (ch.kind === 'sprite' || ch.kind === 'button') {
    for (const c of (inst ?? player.still(char)).children.values()) {
      if (c.clip === undefined) eachMaskFill(player, c, gridMatrix(mul(m, c.matrix), steps), c.char, steps, path, glyph);
    }
  }
}

/** Writes the lines of edit text `t` into `ctx` (twips, under the transform and in the fill style of `ctx`), in the
 *  system font of the name of its font. HTML text loses its tags; `<br>` breaks a line. */
export function editLines(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, t: EditText, player: SwfPlayer) {
  const font = t.font !== undefined ? player.font(t.font) : undefined;
  const h = t.height ?? 240;
  ctx.font = `${h}px ${font ? `"${font.name}", ` : ''}sans-serif`;
  ctx.textBaseline = 'top';
  const text = t.html ? t.text.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '') : t.text;
  text.split(/\r\n|\r|\n/).forEach((l, i) => ctx.fillText(l, t.bounds.xmin + 40, t.bounds.ymin + 40 + i * h * 1.15));
}
