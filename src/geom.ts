// Pure geometry of a Flash display list (no DOM): matrices, colour transforms, boxes and filter extents.
// The renderers draw with it, and `swfkit/node/probe` reads the display list with it in Bun.
import type { ColorTransform, FillStyle, Filter, LineStyle, Matrix, Motion, Rect, Rgba } from './format/doc';
import { IDENTITY } from './format/reader';
import { filterReach } from './filter';
import type { Instance, SwfPlayer } from './play';

/** p * q (apply q first). */
export function mul(p: Matrix, q: Matrix): Matrix {
  return {
    a: p.a * q.a + p.c * q.b, b: p.b * q.a + p.d * q.b,
    c: p.a * q.c + p.c * q.d, d: p.b * q.c + p.d * q.d,
    tx: p.a * q.tx + p.c * q.ty + p.tx, ty: p.b * q.tx + p.d * q.ty + p.ty,
  };
}

/** Flash Player anti-aliases on a grid of this many samples per device px, across and down. */
export const FLASH_GRID = 4;

/**
 * `m` with its translation rounded to 1/`steps` of its unit. Flash Player keeps the translation of the matrix of each
 * object (its own matrix times the matrices above it, the camera first) in whole samples of its anti-aliasing grid:
 * measured with the oracle, a fill edge lands where the rounded translation puts it, not where the exact one does.
 */
export function gridMatrix(m: Matrix, steps: number): Matrix {
  return { a: m.a, b: m.b, c: m.c, d: m.d, tx: Math.round(m.tx * steps) / steps, ty: Math.round(m.ty * steps) / steps };
}

/** The matrix that draws an object with a bitmap (filters or cacheAsBitmap) as Flash Player places that bitmap.
 *  Flash Player makes the bitmap with the object at its place of that time (in samples), and keeps it while the
 *  object only moves. It then draws the bitmap at whole device px: the object keeps the part of a px that it had when
 *  the bitmap was made, and moves in steps of 1 px (the bitmap is at floor(position), `(tx + xmin) >> 2` in
 *  Flash Player; a test chart shows it for filters, cacheAsBitmap, a scale and a parent that moves).
 *  `m`: the device matrix of the object now, before it goes to the sample grid.
 *  `dx`, `dy`: how far the object moved since the bitmap was made, in root twips (`Instance.cache`). `view`: root
 *  twips to device units. `per`: device units a device px. The result is on the sample grid. */
export function cacheSnap(m: Matrix, dx: number, dy: number, view: Matrix, per: number): Matrix {
  const k = FLASH_GRID / per;
  const snap = (now: number, moved: number) => {
    const n = Math.round(now * k), phase = ((Math.round((now - moved) * k) % FLASH_GRID) + FLASH_GRID) % FLASH_GRID;
    return (Math.floor(n / FLASH_GRID) * FLASH_GRID + phase) / k;
  };
  if (!dx && !dy) return gridMatrix(m, k);
  return { a: m.a, b: m.b, c: m.c, d: m.d, tx: snap(m.tx, view.a * dx + view.c * dy), ty: snap(m.ty, view.b * dx + view.d * dy) };
}

export function invert(m: Matrix): Matrix | null {
  const det = m.a * m.d - m.b * m.c;
  if (!det || !Number.isFinite(det)) return null;
  return {
    a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det,
    tx: (m.c * m.ty - m.d * m.tx) / det, ty: (m.b * m.tx - m.a * m.ty) / det,
  };
}

/** Axis-aligned box of `r` under `m`. */
export function box(m: Matrix, r: Rect): Rect {
  const xs = [r.xmin, r.xmax, r.xmin, r.xmax], ys = [r.ymin, r.ymin, r.ymax, r.ymax];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 4; k++) {
    const x = m.a * xs[k]! + m.c * ys[k]! + m.tx, y = m.b * xs[k]! + m.d * ys[k]! + m.ty;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { xmin: x0, xmax: x1, ymin: y0, ymax: y1 };
}

export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  return { xmin: Math.min(a.xmin, b.xmin), xmax: Math.max(a.xmax, b.xmax), ymin: Math.min(a.ymin, b.ymin), ymax: Math.max(a.ymax, b.ymax) };
}

/** A plane homography, row-major 3 x 3: (x, y) goes to ((h0 x + h1 y + h2) / w, (h3 x + h4 y + h5) / w) with
 *  w = h6 x + h7 y + h8. A display object under a 3D transform and the perspective projection has one. */
export type Homography = number[];

/** The inverse of `h` (null when it has none). */
export function homInverse(h: Homography): Homography | null {
  const [a, b, c, d, e, f, g, i, j] = h as [number, number, number, number, number, number, number, number, number];
  const A = e * j - f * i, B = f * g - d * j, C = d * i - e * g;
  const det = a * A + b * B + c * C;
  if (!det) return null;
  return [A / det, (c * i - b * j) / det, (b * f - c * e) / det, B / det, (a * j - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * i) / det, (a * e - b * d) / det];
}

/** Affine `m` after homography `h`. */
export function homMul(m: Matrix, h: Homography): Homography {
  return [
    m.a * h[0]! + m.c * h[3]! + m.tx * h[6]!, m.a * h[1]! + m.c * h[4]! + m.tx * h[7]!, m.a * h[2]! + m.c * h[5]! + m.tx * h[8]!,
    m.b * h[0]! + m.d * h[3]! + m.ty * h[6]!, m.b * h[1]! + m.d * h[4]! + m.ty * h[7]!, m.b * h[2]! + m.d * h[5]! + m.ty * h[8]!,
    h[6]!, h[7]!, h[8]!,
  ];
}

/** Axis-aligned box of `r` under `h`; null when a corner is not in front of the viewer (w <= 0). */
export function homBox(h: Homography, r: Rect): Rect | null {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of [[r.xmin, r.ymin], [r.xmax, r.ymin], [r.xmin, r.ymax], [r.xmax, r.ymax]] as const) {
    const w = h[6]! * x + h[7]! * y + h[8]!;
    if (!(w > 0)) return null;
    const px = (h[0]! * x + h[1]! * y + h[2]!) / w, py = (h[3]! * x + h[4]! * y + h[5]!) / w;
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  return { xmin: x0, xmax: x1, ymin: y0, ymax: y1 };
}

/** The largest scale that `h` gives to box `r`: the longest unit axis of its tangent at the corners of the box. */
export function homScale(h: Homography, r: Rect): number {
  let s = 0;
  for (const [x, y] of [[r.xmin, r.ymin], [r.xmax, r.ymin], [r.xmin, r.ymax], [r.xmax, r.ymax]] as const) {
    const t = homTangent(h, x, y);
    s = Math.max(s, Math.hypot(t.a, t.b), Math.hypot(t.c, t.d));
  }
  return s;
}

/** The part of local box `r` that `h` maps into the frame 0..w x 0..hgt (with `pad` more on each side), as a local box.
 *  `r` itself when a corner of the frame has no point of the plane (it is beyond the horizon), null when nothing of `r`
 *  shows. */
export function homVisible(h: Homography, r: Rect, w: number, hgt: number, pad: number): Rect | null {
  const hi = homInverse(h);
  const f = hi && homBox(hi, { xmin: -pad, xmax: w + pad, ymin: -pad, ymax: hgt + pad });
  if (!f) return r;
  const v = { xmin: Math.max(r.xmin, f.xmin), xmax: Math.min(r.xmax, f.xmax), ymin: Math.max(r.ymin, f.ymin), ymax: Math.min(r.ymax, f.ymax) };
  return v.xmax > v.xmin && v.ymax > v.ymin ? v : null;
}

/** The affine map that `h` makes near local point (x, y) (its tangent). */
function homTangent(h: Homography, x: number, y: number): Matrix {
  const w = h[6]! * x + h[7]! * y + h[8]!;
  const X = (h[0]! * x + h[1]! * y + h[2]!) / w, Y = (h[3]! * x + h[4]! * y + h[5]!) / w;
  const a = (h[0]! - X * h[6]!) / w, b = (h[3]! - Y * h[6]!) / w, c = (h[1]! - X * h[7]!) / w, d = (h[4]! - Y * h[7]!) / w;
  return { a, b, c, d, tx: X - a * x - c * y, ty: Y - b * x - d * y };
}

type M4 = number[];
const m4 = (p: M4, q: M4): M4 => {
  const o = new Array<number>(16).fill(0);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c]! += p[r * 4 + k]! * q[k * 4 + c]!;
  return o;
};
const T4 = (x: number, y: number, z: number): M4 => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
/** A 2D matrix (px) as a 3D one: z passes through. */
const A4 = (m: Matrix): M4 => [m.a, m.c, 0, m.tx, m.b, m.d, 0, m.ty, 0, 0, 1, 0, 0, 0, 0, 1];
const RAD = Math.PI / 180;
function rot4(axis: 0 | 1 | 2, deg: number): M4 {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  if (axis === 0) return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1];
  if (axis === 1) return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1];
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
const twipsToPx = (m: Matrix): Matrix => ({ ...m, tx: m.tx / 20, ty: m.ty / 20 });

/**
 * The transform of the target of motion `mo` at tween frame `t`, in twips of its parent: the homography of its plane
 * under the projection, and its tangent at the registration point as a plain matrix. As
 * fl.motion.Animator3D.setTime3D builds it: initial position, offset, rotations z y x, scale and skew about the
 * transformation point, after `place` (the timeline matrix of the target). `world`: the parent's matrix in root
 * twips. `proj`: focal length and centre in stage px.
 */
export function motionTransform(mo: Motion, t: number, place: Matrix, world: Matrix, proj: { focal: number; cx: number; cy: number }): { matrix: Matrix; persp: Homography } {
  const [ix, iy, iz] = mo.initial ?? [0, 0, 0];
  const [tpx, tpy] = mo.point;
  const kx = mo.skewX[t]! * RAD, ky = mo.skewY[t]! * RAD;
  const skew: Matrix = { a: Math.cos(ky), b: Math.sin(ky), c: -Math.sin(kx), d: Math.cos(kx), tx: 0, ty: 0 };
  const ss = mul(skew, { a: mo.scaleX[t]!, b: 0, c: 0, d: mo.scaleY[t]!, tx: 0, ty: 0 });
  let m = T4(ix + mo.x[t]!, iy + mo.y[t]!, iz + mo.z[t]!);
  m = m4(m4(m4(m, rot4(2, mo.rotationZ[t]!)), rot4(1, mo.rotationY[t]!)), rot4(0, mo.rotationX[t]!));
  m = m4(m4(m, T4(0, 0, -mo.pointZ)), A4(mul(ss, { a: 1, b: 0, c: 0, d: 1, tx: -tpx, ty: -tpy })));
  m = m4(A4(twipsToPx(world)), m4(A4(twipsToPx(place)), m));
  // project in root px: (f X + cx Z, f Y + cy Z) / (f + Z), on the plane z = 0 of the target
  const { focal: f, cx, cy } = proj;
  const col = (r: number) => [m[r * 4]!, m[r * 4 + 1]!, m[r * 4 + 3]!];
  const [X, Y, Z] = [col(0), col(1), col(2)];
  const root: Homography = [
    f * X[0]! + cx * Z[0]!, f * X[1]! + cx * Z[1]!, f * X[2]! + cx * Z[2]!,
    f * Y[0]! + cy * Z[0]!, f * Y[1]! + cy * Z[1]!, f * Y[2]! + cy * Z[2]!,
    Z[0]!, Z[1]!, f + Z[2]!,
  ];
  // back to the parent (px), then twips on both sides; a parent that collapses to a line or a point shows nothing
  const inv = invert(twipsToPx(world));
  if (!inv) return { matrix: { a: 0, b: 0, c: 0, d: 0, tx: 0, ty: 0 }, persp: [0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const h = homMul({ a: 20 * inv.a, b: 20 * inv.b, c: 20 * inv.c, d: 20 * inv.d, tx: 20 * inv.tx, ty: 20 * inv.ty }, root);
  for (const k of [0, 1, 3, 4, 6, 7]) h[k]! /= 20;
  return { matrix: homTangent(h, 0, 0), persp: h };
}

/** The child transform under the parent one (Flash concatenation). */
export function cxMul(p: ColorTransform | undefined, c: ColorTransform | undefined): ColorTransform | undefined {
  if (!p) return c;
  if (!c) return p;
  return {
    rm: c.rm * p.rm, gm: c.gm * p.gm, bm: c.bm * p.bm, am: c.am * p.am,
    ra: c.ra * p.rm + p.ra, ga: c.ga * p.gm + p.ga, ba: c.ba * p.bm + p.ba, aa: c.aa * p.am + p.aa,
  };
}

/** The colour transform that changes nothing. Shared: do not change it. */
export const IDENTITY_CX: ColorTransform = { rm: 1, gm: 1, bm: 1, am: 1, ra: 0, ga: 0, ba: 0, aa: 0 };

export function isIdentityCx(t: ColorTransform | undefined): boolean {
  return !t || (t.rm === 1 && t.gm === 1 && t.bm === 1 && t.am === 1 && !t.ra && !t.ga && !t.ba && !t.aa);
}

/** A colour transform that only multiplies alpha by less than 1: the factor in 1/256 (1..255), else 0. Flash Player
 *  then takes byte * factor >> 8 of each premultiplied byte of a group or a bitmap (measured). */
export function fadeOf(cx: ColorTransform | undefined): number {
  const am = cx ? Math.round(cx.am * 256) : 256;
  return cx && am > 0 && am < 256 && cx.rm === 1 && cx.gm === 1 && cx.bm === 1 && !cx.ra && !cx.ga && !cx.ba && !cx.aa ? am : 0;
}

/** The span code of Flash Player for a bitmap fill (`b`: its character) under `cx`: 0 none, or alpha only (`fadeOf`).
 *  1 the float and table paths. 2 an opaque bitmap under a transform that keeps alpha 255 (measured). */
export function cxPath(b: { kind: string; opaque?: boolean } | undefined, cx: ColorTransform | undefined): number {
  if (fadeOf(cx) || isIdentityCx(cx)) return 0;
  // alpha 255 stays 255 under the byte rule of the transform: (255 * m >> 8) + add
  const keeps255 = cx !== undefined && ((255 * Math.round(cx.am * 256)) >> 8) + cx.aa >= 255;
  return b?.kind === 'bitmap' && b.opaque === true && keeps255 ? 2 : 1;
}

const lerp = (a: number, b: number, r: number) => a + (b - a) * r;
const lerpM = (a: Matrix, b: Matrix, r: number): Matrix => ({ a: lerp(a.a, b.a, r), b: lerp(a.b, b.b, r), c: lerp(a.c, b.c, r), d: lerp(a.d, b.d, r), tx: lerp(a.tx, b.tx, r), ty: lerp(a.ty, b.ty, r) });
/** A colour of a morph at ratio `r` (0..1, the place ratio / 65535): each byte (a * (65536 - R) + b * R + 32768) >> 16
 *  with R the 16-bit ratio (measured). */
const lerpC = (a: Rgba, b: Rgba, r: number): Rgba => {
  const R = Math.round(r * 65535), k = (p: number, q: number) => (p * (65536 - R) + q * R + 32768) >> 16;
  return [k(a[0], b[0]), k(a[1], b[1]), k(a[2], b[2]), k(a[3], b[3])];
};

/** The fill of a morph shape at ratio `r` (0..1). */
export function lerpFill(a: FillStyle, b: FillStyle, r: number): FillStyle {
  if (a.type === 'solid' && b.type === 'solid') return { type: 'solid', color: lerpC(a.color, b.color, r) };
  if (a.type === 'bitmap' && b.type === 'bitmap') return { ...a, matrix: lerpM(a.matrix, b.matrix, r) };
  if ((a.type === 'linear' || a.type === 'radial' || a.type === 'focal') && a.type === b.type) {
    return {
      ...a, matrix: lerpM(a.matrix, b.matrix, r),
      stops: a.stops.map((s, i) => ({ ratio: lerp(s.ratio, b.stops[i]?.ratio ?? s.ratio, r), color: lerpC(s.color, b.stops[i]?.color ?? s.color, r) })),
      ...(a.type === 'focal' && b.type === 'focal' ? { focal: lerp(a.focal, b.focal, r) } : {}),
    } as FillStyle;
  }
  return r < 0.5 ? a : b;
}

/** The line style of a morph shape at ratio `r` (0..1). */
export function lerpLine(a: LineStyle, b: LineStyle, r: number): LineStyle {
  return { ...a, width: lerp(a.width, b.width, r), color: lerpC(a.color, b.color, r) };
}

/** The colour of a solid paint (fill, line, text run) under a colour transform: 0..255 rgb rounded, alpha 0..255. */
export function cxColor(c: Rgba, t?: ColorTransform): Rgba {
  let [r, g, b, a] = c;
  const k = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
  if (t) { r = k(r * t.rm + t.ra); g = k(g * t.gm + t.ga); b = k(b * t.bm + t.ba); a = k(a * t.am + t.aa); }
  return [Math.round(r), Math.round(g), Math.round(b), a];
}

/** How far a filter list draws outside the object, in the units of the caller: `px` units a stage px, `unit` units
 *  a device px (the filters work on device px: `filterReach`). */
export function filterPad(filters: Filter[] | undefined, px: number, unit = 1): number {
  return filterReach(filters, px / unit) * unit;
}

/** The matrix that fits a stage (twips) into a `w` x `h` frame, centred: as the scene shows a movie. */
export function fitView(stage: { x: number; y: number; width: number; height: number }, w: number, h: number): Matrix {
  const s = Math.min(w / stage.width, h / stage.height);
  return { a: s, b: 0, c: 0, d: s, tx: (w - stage.width * s) / 2 - stage.x * s, ty: (h - stage.height * s) / 2 - stage.y * s };
}

/** Box of a character under `m` (in the units `m` maps to; null when it draws nothing). `px` (units a stage px) and
 *  `unit` (units a device px) size the filter extents of its children. */
export function bounds(player: SwfPlayer, char: number, inst: Instance | null, m: Matrix, px: number, unit = 1): Rect | null {
  const ch = player.char(char);
  if (!ch) return null;
  switch (ch.kind) {
    case 'shape': return box(m, ch.bounds);
    case 'morph': return union(box(m, ch.startBounds), box(m, ch.endBounds));
    // the bounds of static text are in the object's own space already (the text matrix moves the glyphs only)
    case 'text': case 'edittext': return box(m, ch.bounds);
    case 'video': return box(m, { xmin: 0, ymin: 0, xmax: ch.width * 20, ymax: ch.height * 20 });
    case 'sprite': case 'button': {
      let r: Rect | null = null;
      for (const c of (inst ?? player.still(char)).children.values()) {
        if (!c.visible && c.clip === undefined) continue;
        let cb: Rect | null;
        if (c.persp) {
          const lb = flatBounds(player, c);
          cb = lb && homBox(homMul(m, c.persp), lb);
        } else {
          cb = bounds(player, c.char, c, mul(m, c.matrix), px, unit);
          // a filtered child draws whole device px
          const pad = c.filters?.length ? filterPad(c.filters, px, unit) + unit : 0;
          if (cb && pad) cb = { xmin: cb.xmin - pad, xmax: cb.xmax + pad, ymin: cb.ymin - pad, ymax: cb.ymax + pad };
        }
        r = union(r, cb);
      }
      return r;
    }
    default: return null;
  }
}

/** Box of an object with a perspective in its own twips, before the projection: its content and its filters (which
 *  Flash runs on the flat object). */
export function flatBounds(player: SwfPlayer, c: Instance): Rect | null {
  const b = bounds(player, c.char, c, IDENTITY, 20, 20);
  const pad = filterPad(c.filters, 20, 20);
  return b && { xmin: b.xmin - pad, xmax: b.xmax + pad, ymin: b.ymin - pad, ymax: b.ymax + pad };
}
