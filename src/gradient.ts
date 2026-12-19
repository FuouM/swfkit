// The gradients of Flash Player at high quality: the rules of Flash Player, and a test chart confirms
// it (docs/RENDERING.md has the rules).
// - A gradient is a ramp of 257 colours (indexes 0..256). A stop with ratio r is at index r. Between two stops the
//   bytes mix with a whole-number division (rounded down). The colour transform changes the stop colours first.
// - A px takes ONE colour of the ramp, with no mix between two indexes: a slow gradient shows bands. Quality "best"
//   draws the same px as "high" (measured with `captureOracle` at quality "best"). The plugin has code that mixes and
//   dithers, for a raster quality of 8 or more: no quality of an embed or of `_quality` gives that.
// - The place of a px in the gradient is the place of its top left corner.
// - A linear gradient rounds its index down. A radial or focal gradient rounds it to the nearest.
// - A radial gradient without a focal point and with spread "pad" never goes below index 8: the plugin holds the
//   square of the distance at 0.001 or more, so the centre is a flat disc.
// - With spread "reflect" or "repeat" the plugin takes 255/256 of the translation of the gradient matrix (it takes
//   all of it with "pad"), so such a gradient is nearer to the origin of its shape.
import type { ColorTransform, Matrix, Rgba } from './format/doc';

/** Colours in a ramp. */
export const RAMP = 257;
/** The smallest square of the distance of a plain radial gradient (the radius of the gradient is 1). */
export const RADIAL_FLOOR = 0.001;
/** Half the side of the Flash gradient square, in gradient units. */
export const GRADIENT_HALF = 16384;
/** The largest focal point, in 1/256 of the radius. */
const FOCAL_MAX = 250;

export type GradientKind = 'linear' | 'radial' | 'focal';
export type GradientSpread = 'pad' | 'reflect' | 'repeat';
export interface RampStop { ratio: number; color: Rgba }

/** 0..255 with a colour transform as the plugin applies it: the factor has 8 fraction bits, the product is rounded
 *  down. */
function cxByte(v: number, mul: number, add: number): number {
  const r = ((Math.round(mul * 256) * v) >> 8) + Math.round(add);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

/** A solid colour under a colour transform as the plugin holds it: premultiplied bytes. The colour transform works on
 *  the straight bytes (`cxByte`), then alpha 0 gives 0 and alpha < 255 gives c * (alpha + 1) >> 8, as in a ramp. */
export function solidColor(c: Rgba, cx: ColorTransform | undefined): Rgba {
  let r = Math.round(c[0]), g = Math.round(c[1]), b = Math.round(c[2]), a = Math.round(c[3]);
  if (cx) { r = cxByte(r, cx.rm, cx.ra); g = cxByte(g, cx.gm, cx.ga); b = cxByte(b, cx.bm, cx.ba); a = cxByte(a, cx.am, cx.aa); }
  if (a === 255) return [r, g, b, a];
  if (a === 0) return [0, 0, 0, 0];
  return [(r * (a + 1)) >> 8, (g * (a + 1)) >> 8, (b * (a + 1)) >> 8, a];
}

const toLinear = (v: number): number => {
  const f = Math.fround(v / 255);
  return Math.trunc(Math.fround(f > Math.fround(0.04045) ? Math.pow((f + 0.055) / 1.055, 2.4) : f / Math.fround(12.92)) * 255);
};
const toSrgb = (v: number): number => {
  const f = Math.fround(v / 255);
  return Math.trunc(Math.fround(f > Math.fround(0.0031308) ? Math.fround(Math.pow(f, 1 / 2.4)) * Math.fround(1.055) - Math.fround(0.055) : f * Math.fround(12.92)) * 255);
};

/** The ramp of a gradient: `RAMP` colours of 4 bytes, premultiplied as the plugin holds them ((alpha + 1) * c >> 8). */
export function gradientRamp(stops: readonly RampStop[], linearRgb: boolean, cx: ColorTransform | undefined): Uint8Array {
  const out = new Uint8Array(RAMP * 4);
  const cols = stops.map((s) => {
    const [r, g, b, a] = s.color;
    const c = cx
      ? [cxByte(r, cx.rm, cx.ra), cxByte(g, cx.gm, cx.ga), cxByte(b, cx.bm, cx.ba), cxByte(Math.round(a), cx.am, cx.aa)]
      : [r, g, b, Math.round(a)];
    return linearRgb ? [toLinear(c[0]!), toLinear(c[1]!), toLinear(c[2]!), c[3]!] : c;
  });
  let lo = 0, hi = stops[0]!.ratio, from = cols[0]!, to = cols[0]!, next = 1;
  for (let i = 0; i < RAMP; i++) {
    if (hi < i) {
      from = to;
      lo = hi;
      if (next < stops.length) { to = cols[next]!; hi = stops[next]!.ratio; next++; } else hi = 256;
    }
    const w1 = hi - i, w0 = i - lo, span = w0 + w1;
    const v = [0, 0, 0, 0];
    for (let c = 0; c < 4; c++) v[c] = span < 1 ? from[c]! : Math.trunc((to[c]! * w0 + from[c]! * w1) / span) & 0xff;
    if (linearRgb) for (let c = 0; c < 3; c++) v[c] = toSrgb(v[c]!);
    const a = v[3]!;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = a === 255 ? v[c]! : a === 0 ? 0 : (v[c]! * (a + 1)) >> 8;
    out[i * 4 + 3] = a;
  }
  return out;
}

/** The plugin draws a radial gradient without a focal point and with spread "pad" with its own code (`plain`). Every
 *  other radial gradient goes through the code of the focal gradient. */
export function plainRadial(kind: GradientKind, spread: GradientSpread, focal: number): boolean {
  return kind !== 'linear' && spread === 'pad' && Math.round(focal * 256) === 0;
}

/** The focal point as the plugin holds it: at most 250/256 of the radius. */
export function focalPoint(focal: number): number {
  return Math.min(FOCAL_MAX, Math.max(-FOCAL_MAX, Math.round(focal * 256))) / 256;
}

/** The ramp index of a point (x, y) of the gradient square (-1..1; the radius of a radial gradient is 1). The paint
 *  shader of the GPU renderer has the same code: this copy is the oracle of the tests. */
export function gradientIndex(kind: GradientKind, spread: GradientSpread, focal: number, x: number, y: number): number {
  let v: number;
  if (kind === 'linear') v = Math.floor((x + 1) * 128);
  else if (plainRadial(kind, spread, focal)) return Math.round(Math.min(256, 256 * Math.sqrt(Math.max(x * x + y * y, RADIAL_FLOOR))));
  else {
    const f = focalPoint(focal), k = 1 / (1 - f * f), xf = x - f, b = xf * f * k;
    v = Math.round((b + Math.sqrt((xf * xf + y * y) * k + b * b)) * 256);
  }
  if (spread === 'pad') return Math.min(256, Math.max(0, v));
  return (spread === 'reflect' && (v & 0x100) !== 0 ? ~v : v) & 0xff;
}

/** The matrix of a gradient fill as the plugin uses it. */
export function gradientMatrix(m: Matrix, spread: GradientSpread): Matrix {
  return spread === 'pad' ? m : { ...m, tx: (m.tx * 255) / 256, ty: (m.ty * 255) / 256 };
}
