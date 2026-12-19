// The bitmap fills of Flash Player, as a test chart confirms them
// (docs/RENDERING.md has the rules).
// - A px takes its colour at one place of the bitmap. For a fill without rotation or skew that place is the px
//   centre. In general it is the px corner, plus half the length of the gradient of the bitmap coordinate, plus the
//   most negative of its two steps (the step of a px across and the step of a px down).
// - The steps (texels a px) and the start are 16.16 fixed numbers. For each half-size level the six
//   numbers are halved with an integer division that rounds toward 0. Then offsets go to the start, from the steps
//   of the level: the most negative step (or 0), and for a smooth fill -(1 - |gradient|) / 2, else |gradient| / 2,
//   each rounded to the nearest 1/65536. A px (x, y) samples at its corner: u = du/dx x + du/dy y + start, texel
//   u >> 16, smooth weight (u >> 8) & 255. A smooth fill at 1 texel a px across, without rotation and with a start on
//   whole texels samples without the mix.
// - While the smallest scale is more than 0x1ffff / 0x10000 texels a px, Flash Player draws from a bitmap of half the
//   size (each texel is the mean of 2 x 2 texels, rounded down), also for a fill without smoothing. A bitmap has a
//   half-size bitmap only when its width and its height are even.
// - A fill that does not repeat continues the px of the bitmap edge to the outside.
// - The smooth mix works on premultiplied bytes with weights of 8 bits (the bits 8..15 of the 16.16 coordinate). It
//   mixes two texels at a time: a + ((b - a) * weight >> 8). The plugin has three loops for it. A fill without
//   rotation that does not repeat mixes down first, then across. A fill with a rotation, or one that repeats, mixes
//   across first. The last 1 to 3 px of a run of px mix with 4 weights at once: the renderers do not follow that
//   loop (the runs depend on the edges of the shape), so some px differ by 1 or 2 levels.
// - In a smooth fill that does not repeat, a px whose texel (u >> 16, v >> 16) is on the edge of the bitmap or outside
//   it takes another code: see `bitmapRim`.
import { rint } from './fixed';
import type { Matrix } from './format/doc';

/** Texels a px in 16.16: over this scale Flash Player draws from the half-size bitmap. */
const MIP_OVER = 0x1ffff;

/** Where a fill samples its bitmap. `inv` gives, for the CENTRE of a device px, the bitmap coordinate that Flash
 *  Player samples (a texel of mip `level` covers i..i + 1), in floats. `steps` (du/dx, dv/dx, du/dy, dv/dy) and
 *  `start` (u, v at the corner of device px 0, 0) are the 16.16 numbers of the plugin at that level: a px (x, y)
 *  samples at steps * (x, y) + start. `smooth`: the fill mixes texels. `w` and `h` are the size of the mip. */
export interface BitmapPlace {
  inv: Matrix; level: number; w: number; h: number;
  steps: [number, number, number, number]; start: [number, number]; smooth: boolean;
}

/** `inv` maps device units to bitmap texels, `per` units are a device px, the bitmap is `w` x `h`. */
export function bitmapPlace(inv: Matrix, per: number, w: number, h: number, smooth: boolean): BitmapPlace {
  const q = (v: number) => Math.round(v * per * 65536) / 65536;
  const a = q(inv.a), b = q(inv.b), c = q(inv.c), d = q(inv.d);
  const tx = inv.tx - (a + c) / 2 + Math.hypot(a, c) / 2 + Math.min(0, a, c);
  const ty = inv.ty - (b + d) / 2 + Math.hypot(b, d) / 2 + Math.min(0, b, d);
  let A = a * 65536, B = b * 65536, C = c * 65536, D = d * 65536, U = Math.round(inv.tx * 65536), V = Math.round(inv.ty * 65536);
  let level = 0, k = 1;
  for (let n = Math.trunc(Math.sqrt(Math.min(A * A + C * C, B * B + D * D, A * A + B * B, C * C + D * D))); n > MIP_OVER && w % 2 === 0 && h % 2 === 0 && w >= 2 && h >= 2; n = Math.trunc(n / 2)) {
    A = Math.trunc(A / 2); B = Math.trunc(B / 2); C = Math.trunc(C / 2); D = Math.trunc(D / 2); U = Math.trunc(U / 2); V = Math.trunc(V / 2);
    level++;
    k /= 2;
    w /= 2;
    h /= 2;
  }
  // a smooth fill of 1 texel a px across, not turned, that starts on whole texels samples as one without smoothing
  const mix = smooth && !(((Math.abs(A) + 15) & ~31) === 0x10000 && B === 0 && C === 0 && (U & 0xffff) === 0 && (V & 0xffff) === 0);
  const gu = Math.sqrt(A * A + C * C), gv = Math.sqrt(B * B + D * D);
  const su = Math.min(0, A, C) + (mix ? -rint((65536 - gu) / 2) : rint(gu / 2));
  const sv = Math.min(0, B, D) + (mix ? -rint((65536 - gv) / 2) : rint(gv / 2));
  return {
    inv: { a: (a / per) * k, b: (b / per) * k, c: (c / per) * k, d: (d / per) * k, tx: tx * k, ty: ty * k }, level, w, h,
    steps: [A, B, C, D], start: [U + su, V + sv], smooth: mix,
  };
}

/** The order of the smooth mix of a fill (`inv` of `bitmapPlace`): 'yx' down first, 'xy' across first. */
export function bitmapMix(inv: Matrix, repeat: boolean): 'xy' | 'yx' {
  return inv.b === 0 && !repeat ? 'yx' : 'xy';
}

/** How a smooth fill that does not repeat draws a px whose texel is on the edge of the bitmap or outside it (the
 *  Flash Player draws those px one at a time): 1 the 4 weights of the texels clamped to the bitmap; 2 the box
 *  mean of the texels that the px covers, without the texels of alpha 0; 3 the box mean of all of them. The box mean
 *  is for a step over 1 texel a px (`steps` of `bitmapPlace`), except for a fill with alpha over a bitmap whose edge
 *  px all have alpha 0 (`clearRim`, called only then). The paint shader of the GPU renderer has the code. */
export function bitmapRim(steps: BitmapPlace['steps'], alpha: boolean, edgeClear: () => boolean): 1 | 2 | 3 {
  const [A, B, C, D] = steps;
  if (Math.max(Math.abs(A), Math.abs(C)) <= 0x10000 && Math.max(Math.abs(B), Math.abs(D)) <= 0x10000) return 1;
  if (!alpha) return 2;
  return edgeClear() ? 1 : 3;
}

/** The flag of a bitmap that `bitmapRim` reads: at most 0x40000 px, and the px of its first and last
 *  rows and columns all have alpha 0. `data` is RGBA bytes, `w` x `h`. */
export function clearRim(data: Uint8Array, w: number, h: number): boolean {
  if (w * h > 0x40000) return false;
  for (let x = 0; x < w; x++) if (data[x * 4 + 3] !== 0 || data[((h - 1) * w + x) * 4 + 3] !== 0) return false;
  for (let y = 0; y < h; y++) if (data[y * w * 4 + 3] !== 0 || data[(y * w + w - 1) * 4 + 3] !== 0) return false;
  return true;
}

/** The smooth mix of one channel: the texels `a` (top left), `b` (top right), `c` (low left), `d` (low right) as
 *  premultiplied bytes, the weights `fx` and `fy` 0..255. The paint shader of the GPU renderer has the same code: this
 *  copy is the oracle of the tests. */
export function smoothMix(order: 'xy' | 'yx', a: number, b: number, c: number, d: number, fx: number, fy: number): number {
  const two = (p: number, q: number, f: number) => p + (((q - p) * f) >> 8);
  return order === 'xy' ? two(two(a, b, fx), two(c, d, fx), fy) : two(two(a, c, fy), two(b, d, fy), fx);
}

/** Premultiplied RGBA bytes from straight RGBA bytes. */
export function premultiply(rgba: Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    out[i] = Math.round((rgba[i]! * a) / 255);
    out[i + 1] = Math.round((rgba[i + 1]! * a) / 255);
    out[i + 2] = Math.round((rgba[i + 2]! * a) / 255);
    out[i + 3] = a;
  }
  return out;
}

/** The half-size bitmap of premultiplied RGBA bytes (`w` and `h` even): the mean of 2 x 2 texels, rounded down. */
export function halfBitmap(data: Uint8Array, w: number, h: number): Uint8Array {
  const hw = w / 2, out = new Uint8Array(hw * (h / 2) * 4);
  for (let y = 0; y < h / 2; y++) for (let x = 0; x < hw; x++) {
    const i = (2 * y * w + 2 * x) * 4, o = (y * hw + x) * 4;
    for (let c = 0; c < 4; c++) out[o + c] = (data[i + c]! + data[i + 4 + c]! + data[i + w * 4 + c]! + data[i + w * 4 + 4 + c]!) >> 2;
  }
  return out;
}
