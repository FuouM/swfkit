// The filters of Flash Player as numbers: blur, glow and drop shadow. The rules are those of Flash Player
// (the kernel of the drop shadow filter, which the glow shares) and the blur arithmetic that the
// filter chart shows (the oracle frames of a chart of bars and squares: each cell is exact with these functions).
//
// Flash Player draws an object with filters into a bitmap of whole px (premultiplied, 8 bits a channel), then runs
// each filter on that bitmap. The functions here work on one 8-bit plane of such a bitmap. The GPU renderer has the
// same arithmetic in its filter shaders (gpu.ts); the Canvas2D renderer calls these functions (soft.ts).
import { rint } from './fixed';
import type { Filter } from './format/doc';

/** How far a blur of some passes reaches, as a factor of its width: the plugin sizes its buffer with it (index:
 *  passes). */
const PASS_REACH = [0, 1, 2.1, 2.7, 3.1, 3.5, 3.8, 4, 4.2, 4.4, 4.6];

/** A blur narrower than this does nothing. */
const BLUR_MIN = 1.00001;

/** The width in device px of a blur of `blur` stage px at `s` device px a stage px. A blur of 1 px is no blur, at
 *  any scale. */
export function blurWidth(blur: number, s: number): number {
  return (blur - 1) * s + 1;
}

/** True when a filter with these blur widths (device px) blurs. */
export function blurs(wx: number, wy: number): boolean {
  return wx > BLUR_MIN || wy > BLUR_MIN;
}

/** Device px that a filter list draws outside the object, at `s` device px a stage px: the pad of the plugin's
 *  buffer for each filter. A blur of many passes reaches further than this pad, and Flash Player cuts it there.
 *  `inner` false: leave out the inner glows and shadows (they draw nothing outside the object). */
export function filterReach(filters: Filter[] | undefined, s: number, inner = true): number {
  let pad = 0;
  for (const f of filters ?? []) {
    if (f.type === 'colorMatrix' || f.type === 'convolution' || (!inner && 'inner' in f && f.inner)) continue;
    const reach = f.passes <= 10 ? PASS_REACH[f.passes]! : f.passes >> 1;
    const w = Math.max(blurWidth(f.blurX, s), blurWidth(f.blurY, s), 1);
    pad += rint((reach * w + 1) / 2) + 1;
    if ('distance' in f) pad += Math.ceil(Math.abs(f.distance) * s) + 1;
  }
  return pad;
}

/** Device px that the filter rect of Flash Player adds on each side of an object, at `s` device px a
 *  stage px: the reach of `filterReach` without the px of the buffer, outer filters only. The bitmap of an object
 *  with filters starts there, at a whole px. */
export function filterRect(filters: Filter[] | undefined, s: number): number {
  let pad = 0;
  for (const f of filters ?? []) {
    if (f.type === 'colorMatrix' || f.type === 'convolution' || ('inner' in f && f.inner)) continue;
    const reach = f.passes <= 10 ? PASS_REACH[f.passes]! : f.passes >> 1;
    pad += rint((reach * Math.max(blurWidth(f.blurX, s), blurWidth(f.blurY, s), 1) + 1) / 2);
    if ('distance' in f) pad += Math.ceil(Math.abs(f.distance) * s);
  }
  return pad;
}

/** One pass of a box blur of width `w` px along x (`step` 1) or y (`step` = the row length) on a plane of `n`
 *  values in lines of `len` values `stride` apart. The box is centred on the px: a px inside it counts 1, the px at
 *  each end counts the part of it that the box covers. The result is rounded down. */
function boxPass(src: Uint8Array, dst: Uint8Array, lines: number, len: number, stride: number, step: number, w: number) {
  const r = (w - 1) / 2, full = Math.floor(r), part = r - full;
  for (let l = 0; l < lines; l++) {
    const o = l * stride;
    for (let i = 0; i < len; i++) {
      let s = 0;
      const a = Math.max(0, i - full), b = Math.min(len - 1, i + full);
      for (let k = a; k <= b; k++) s += src[o + k * step]!;
      if (part > 0) {
        if (i - full - 1 >= 0) s += part * src[o + (i - full - 1) * step]!;
        if (i + full + 1 < len) s += part * src[o + (i + full + 1) * step]!;
      }
      dst[o + i * step] = Math.floor(s / w + 1e-9);
    }
  }
}

/** The box blur of a filter on one plane (`width` x `height` values): all passes along x, then all passes along y.
 *  `wx`, `wy`: the blur widths in px (`blurWidth`). Returns the plane itself when nothing blurs. */
export function boxBlur(plane: Uint8Array, width: number, height: number, wx: number, wy: number, passes: number): Uint8Array {
  if (!blurs(wx, wy)) return plane;
  const bufs = [new Uint8Array(plane.length), new Uint8Array(plane.length)];
  let src: Uint8Array = plane, k = 0;
  const pass = (lines: number, len: number, stride: number, step: number, w: number) => {
    if (w <= BLUR_MIN) return;
    for (let p = 0; p < passes; p++) {
      const dst = bufs[k]!;
      boxPass(src, dst, lines, len, stride, step, w);
      src = dst;
      k ^= 1;
    }
  };
  pass(height, width, width, 1, wx);
  pass(width, height, 1, width, wy);
  return src;
}

/** Where the shadow of a px comes from: the whole px offset (`ix`, `iy`) and the 8-bit weights of the four px
 *  around the source point (they add up to 256). */
export interface ShadowTaps {
  ix: number;
  iy: number;
  /** Weight of the px at (x - ix, y - iy). */
  near: number;
  /** Weight of the px at (x - ix - 1, y - iy). */
  left: number;
  /** Weight of the px at (x - ix, y - iy - 1). */
  up: number;
  /** Weight of the px at (x - ix - 1, y - iy - 1). */
  far: number;
}

/** The taps of a shadow `distance` stage px away at `angle` (radians, y down), at `s` device px a stage px. The
 *  offset is kept in 1/256 px. The three first weights are rounded down and the far px takes the rest. */
export function shadowTaps(angle: number, distance: number, s: number): ShadowTaps {
  const x8 = rint(Math.cos(angle) * distance * s * 256), y8 = rint(Math.sin(angle) * distance * s * 256);
  const fx = x8 & 255, fy = y8 & 255;
  const near = ((256 - fy) * (256 - fx)) >> 8, left = ((256 - fy) * fx) >> 8, up = ((256 - fx) * fy) >> 8;
  return { ix: x8 >> 8, iy: y8 >> 8, near, left, up, far: 256 - near - left - up };
}

/** The alpha plane of a shadow: the (blurred) alpha plane moved by the taps. Outside the plane the alpha is 0. */
export function shadowAlpha(alpha: Uint8Array, width: number, height: number, t: ShadowTaps): Uint8Array {
  const out = new Uint8Array(alpha.length);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : alpha[y * width + x]!);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = x - t.ix, sy = y - t.iy;
      out[y * width + x] = (at(sx - 1, sy - 1) * t.far + at(sx, sy - 1) * t.up + at(sx - 1, sy) * t.left + at(sx, sy) * t.near) >> 8;
    }
  }
  return out;
}

/** The strength of a glow or shadow as the plugin keeps it: 8.8 fixed point, at most 255. */
export function strength88(strength: number): number {
  return Math.min(0xff00, Math.max(0, Math.trunc(strength * 256)));
}

/** A shadow alpha times a strength (`strength88`), at most 255. */
export function strong(alpha: number, s88: number): number {
  return Math.min(255, (alpha * s88) >> 8);
}

/** A channel `c` times an alpha `a` (both 0..255), as the plugin multiplies a colour. */
export function mul255(c: number, a: number): number {
  const p = c * a;
  return (p + 128 + ((p + 127) >> 8)) >> 8;
}

/** A channel of a bitmap `under` a px of alpha `a` drawn over it: what stays of it. */
export function under(c: number, a: number): number {
  return (c * (256 - a)) >> 8;
}

/** A glow or a drop shadow `f` on the premultiplied planes `p` (r, g, b, a; `width` x `height` px), at `s` device px a
 *  stage px. The planes change in place. */
export function shadowPlanes(p: Uint8Array[], width: number, height: number, f: Extract<Filter, { type: 'glow' | 'dropShadow' }>, s: number) {
  const n = width * height, alpha = p[3]!;
  let from = alpha;
  if (f.inner) {
    from = new Uint8Array(n);
    for (let i = 0; i < n; i++) from[i] = 255 - alpha[i]!;
  }
  const blurred = boxBlur(from, width, height, blurWidth(f.blurX, s), blurWidth(f.blurY, s), f.passes);
  const shadow = f.type === 'dropShadow' && f.distance !== 0 ? shadowAlpha(blurred, width, height, shadowTaps(f.angle, f.distance, s)) : blurred;
  const s88 = strength88(f.strength), ca = f.color[3];
  const col = [mul255(f.color[0], ca), mul255(f.color[1], ca), mul255(f.color[2], ca), ca];
  const alone = f.knockout || (f.type === 'dropShadow' && f.hideObject);
  for (let i = 0; i < n; i++) {
    const a = strong(shadow[i]!, s88), sa = alpha[i]!, ga = mul255(ca, a);
    for (let c = 0; c < 4; c++) {
      const g = mul255(col[c]!, a), v = p[c]![i]!;
      let o: number;
      if (f.inner) o = alone ? mul255(g, sa) : c === 3 ? sa : mul255(g, sa) + mul255(v, 255 - ga);
      else if (f.knockout) o = mul255(g, 255 - sa);
      else if (alone) o = g;
      else o = v + under(g, sa);
      p[c]![i] = Math.min(255, o);
    }
  }
}

/**
 * Runs a filter list on a bitmap of straight-alpha RGBA px (as a canvas gives them), in place, at `s` device px a
 * stage px. The filters work on the premultiplied px. Returns the filter types that it does not run. Inner glow and
 * shadow, and the colour matrix, follow the look of Flash Player frames, not its code.
 */
export function runFilters(rgba: Uint8ClampedArray, width: number, height: number, filters: Filter[], s: number): string[] {
  const n = width * height, failed: string[] = [];
  const p: Uint8Array[] = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)];
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3]!;
    p[3]![i] = a;
    for (let c = 0; c < 3; c++) p[c]![i] = Math.round((rgba[i * 4 + c]! * a) / 255);
  }
  for (const f of filters) {
    switch (f.type) {
      case 'blur': {
        const wx = blurWidth(f.blurX, s), wy = blurWidth(f.blurY, s);
        for (let c = 0; c < 4; c++) p[c] = boxBlur(p[c]!, width, height, wx, wy, f.passes);
        break;
      }
      case 'glow': case 'dropShadow':
        shadowPlanes(p, width, height, f, s);
        break;
      case 'colorMatrix': {
        const m = f.matrix, v = [0, 0, 0, 0];
        for (let i = 0; i < n; i++) {
          const a = p[3]![i]!;
          for (let c = 0; c < 3; c++) v[c] = a ? Math.min(255, (p[c]![i]! * 255) / a) : 0;
          v[3] = a;
          const oa = Math.min(255, Math.max(0, m[15]! * v[0]! + m[16]! * v[1]! + m[17]! * v[2]! + m[18]! * a + m[19]!));
          for (let c = 0; c < 3; c++) {
            const o = Math.min(255, Math.max(0, m[c * 5]! * v[0]! + m[c * 5 + 1]! * v[1]! + m[c * 5 + 2]! * v[2]! + m[c * 5 + 3]! * a + m[c * 5 + 4]!));
            p[c]![i] = Math.round((o * oa) / 255);
          }
          p[3]![i] = Math.round(oa);
        }
        break;
      }
      default:
        if (!failed.includes(f.type)) failed.push(f.type);
    }
  }
  for (let i = 0; i < n; i++) {
    const a = p[3]![i]!;
    rgba[i * 4 + 3] = a;
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = a ? (p[c]![i]! * 255) / a : 0;
  }
  return failed;
}
