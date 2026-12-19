// The CPU raster of the Canvas2D renderer (draw.ts). It follows the byte rules of the GPU renderer (gpu.ts and the
// shaders of glsl.ts) on buffers of premultiplied bytes, so the two renderers draw the same px:
// - A buffer holds the sample grid of Flash Player: SS x SS samples a device px, as a target of the GPU renderer. A
//   fill or a line covers the samples that scan.ts finds (rectangles of samples). Each sample also holds the count of
//   the open masks that cover it (the stencil count of gpu.ts). A paint draws only where that count is the level of
//   the open masks.
// - A paint takes one colour for each device px (a solid colour, a gradient ramp index, a bitmap texel, a text px) and
//   blends it over each covered sample in bytes: s + ((d * (256 - s.a)) >> 8), as Flash Player blends.
// - A px of the frame is the mean of its samples in bytes, rounded down.
// - A group composites its buffer onto the buffer below with its colour transform and blend mode, in bytes.
// docs/RENDERING.md has the rules.
import type { ColorTransform, Filter } from './format/doc';
import { boxBlur, blurWidth, shadowPlanes } from './filter';
import { FLASH_GRID as SS } from './geom';
import { RADIAL_FLOOR } from './gradient';
import { RCPPS } from './rcpps';

/** The blend mode codes of FRAG_COMP (glsl.ts `BLEND_MODE`): 0 normal (a layer), 8 add, the others read the target. */
const ADD = 8, SUBTRACT = 9, INVERT = 10, OVERLAY = 6;

/** A buffer of samples: premultiplied RGBA bytes and a mask count for each sample, over a box of whole device px
 *  of the frame. The arrays grow and are never made again for a smaller box. */
export class Samples {
  /** The box in device px of the frame: left, top, width, height. */
  x = 0;
  y = 0;
  w = 0;
  h = 0;
  /** Samples a row: w * SS. */
  stride = 0;
  data = new Uint8ClampedArray(0);
  masks = new Uint8Array(0);
  /** Draws change only the samples in this box (frame samples, x0 y0 inclusive, x1 y1 exclusive). */
  cx0 = 0;
  cy0 = 0;
  cx1 = 0;
  cy1 = 0;

  /** Sets the box (device px of the frame) and clears it: no colour, no masks. The clip is the whole box. */
  reset(x: number, y: number, w: number, h: number) {
    this.x = x;
    this.y = y;
    this.w = Math.max(0, w);
    this.h = Math.max(0, h);
    this.stride = this.w * SS;
    const n = this.stride * this.h * SS;
    if (this.masks.length < n) {
      this.data = new Uint8ClampedArray(n * 4);
      this.masks = new Uint8Array(n);
    } else {
      this.data.fill(0, 0, n * 4);
      this.masks.fill(0, 0, n);
    }
    this.clip(-Infinity, -Infinity, Infinity, Infinity);
  }

  /** Sets the clip to box x0..x1, y0..y1 (frame samples) inside the buffer. */
  clip(x0: number, y0: number, x1: number, y1: number) {
    this.cx0 = Math.max(x0, this.x * SS);
    this.cy0 = Math.max(y0, this.y * SS);
    this.cx1 = Math.min(x1, (this.x + this.w) * SS);
    this.cy1 = Math.min(y1, (this.y + this.h) * SS);
  }

  /** Clears the samples of box x0..x1, y0..y1 (frame samples) inside the buffer: no colour, no masks. */
  clear(x0: number, y0: number, x1: number, y1: number) {
    x0 = Math.max(x0, this.x * SS); y0 = Math.max(y0, this.y * SS);
    x1 = Math.min(x1, (this.x + this.w) * SS); y1 = Math.min(y1, (this.y + this.h) * SS);
    if (x1 <= x0 || y1 <= y0) return;
    for (let y = y0; y < y1; y++) {
      const j = this.index(x0, y);
      this.data.fill(0, j * 4, (j + x1 - x0) * 4);
      this.masks.fill(0, j, j + x1 - x0);
    }
  }

  /** The index of frame sample (sx, sy) in the buffer. */
  index(sx: number, sy: number): number {
    return (sy - this.y * SS) * this.stride + (sx - this.x * SS);
  }

  /** Puts straight RGBA px (`rgba`, the px of the box, as `getImageData` gives them) into every sample of their px,
   *  premultiplied. */
  load(rgba: Uint8ClampedArray) {
    const d = this.data;
    for (let Y = 0; Y < this.h; Y++) for (let X = 0; X < this.w; X++) {
      const o = (Y * this.w + X) * 4, a = rgba[o + 3]!;
      const r = Math.round((rgba[o]! * a) / 255), g = Math.round((rgba[o + 1]! * a) / 255), b = Math.round((rgba[o + 2]! * a) / 255);
      for (let j = 0; j < SS; j++) {
        let k = ((Y * SS + j) * this.stride + X * SS) * 4;
        for (let i = 0; i < SS; i++, k += 4) { d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = a; }
      }
    }
  }

  /** The mean of the samples of px (X, Y) of the buffer box (0-based) in bytes, rounded down (premultiplied), into
   *  `out` at `o`. */
  mean(X: number, Y: number, out: Uint8ClampedArray | Uint8Array, o: number) {
    const d = this.data;
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < SS; j++) {
      let k = ((Y * SS + j) * this.stride + X * SS) * 4;
      for (let i = 0; i < SS; i++, k += 4) { r += d[k]!; g += d[k + 1]!; b += d[k + 2]!; a += d[k + 3]!; }
    }
    const n = SS * SS;
    out[o] = Math.floor(r / n); out[o + 1] = Math.floor(g / n); out[o + 2] = Math.floor(b / n); out[o + 3] = Math.floor(a / n);
  }

  /** Writes the premultiplied px `px` (the px of the box, 4 bytes each) into every sample of their px. */
  spread(px: Uint8ClampedArray | Uint8Array) {
    const d = this.data;
    for (let Y = 0; Y < this.h; Y++) for (let X = 0; X < this.w; X++) {
      const o = (Y * this.w + X) * 4;
      for (let j = 0; j < SS; j++) {
        let k = ((Y * SS + j) * this.stride + X * SS) * 4;
        for (let i = 0; i < SS; i++, k += 4) { d[k] = px[o]!; d[k + 1] = px[o + 1]!; d[k + 2] = px[o + 2]!; d[k + 3] = px[o + 3]!; }
      }
    }
  }

  /** The px of the box as straight RGBA bytes for `putImageData`: the mean of the samples, alpha divided out. */
  straight(out: Uint8ClampedArray) {
    for (let Y = 0; Y < this.h; Y++) for (let X = 0; X < this.w; X++) {
      const o = (Y * this.w + X) * 4;
      this.mean(X, Y, out, o);
      const a = out[o + 3]!;
      for (let c = 0; c < 3; c++) out[o + c] = a ? Math.min(255, Math.round((out[o + c]! * 255) / a)) : 0;
    }
  }
}

/** The box of rectangle `i` of `rects` (scan.ts: x0, y0, x1, y1) moved by `tx`, `ty` and cut to the clip of `t`, into
 *  `R`; false when it is empty. */
const R = new Int32Array(4);
function rect(t: Samples, rects: Float32Array, i: number, tx: number, ty: number): boolean {
  R[0] = Math.max(rects[i]! + tx, t.cx0);
  R[1] = Math.max(rects[i + 1]! + ty, t.cy0);
  R[2] = Math.min(rects[i + 2]! + tx, t.cx1);
  R[3] = Math.min(rects[i + 3]! + ty, t.cy1);
  return R[0] < R[2] && R[1] < R[3];
}

/** A paint: the colour of each device px of the frame. */
export abstract class Paint {
  /** The colour of the px of the last `at`: premultiplied bytes. */
  readonly c = new Int32Array(4);
  /** Text only: the density of each channel of the px (saffron.ts), else null. */
  density: Int32Array | null = null;
  /** Sets `c` (and `density`) to the colour of device px (X, Y) of the frame. */
  abstract at(X: number, Y: number): void;
}

/** Paints the samples of the rectangles `rects` (moved by `tx`, `ty`) whose mask count is `level`, as a cover of the
 *  GPU renderer: `s` over the sample in bytes (s + ((d * (256 - s.a)) >> 8)), or a text px as `textByte` of
 *  saffron.ts blends it with the density of each channel. */
export function cover(t: Samples, rects: Float32Array, tx: number, ty: number, level: number, p: Paint) {
  const d = t.data, mk = t.masks, c = p.c;
  for (let i = 0; i < rects.length; i += 4) {
    if (!rect(t, rects, i, tx, ty)) continue;
    const x0 = R[0]!, y0 = R[1]!, x1 = R[2]!, y1 = R[3]!;
    for (let y = y0; y < y1; y++) {
      const Y = Math.floor(y / SS);
      let last = NaN, j = t.index(x0, y);
      for (let x = x0; x < x1; x++, j++) {
        if (mk[j] !== level) continue;
        const X = Math.floor(x / SS);
        if (X !== last) { p.at(X, Y); last = X; }
        const k = p.density, o = j * 4;
        if (k) {
          for (let n = 0; n < 4; n++) d[o + n] = d[o + n]! + (((c[n]! - ((d[o + n]! * c[3]!) >> 8)) * k[n]!) >> 8);
        } else {
          const keep = 256 - c[3]!;
          d[o] = c[0]! + ((d[o]! * keep) >> 8);
          d[o + 1] = c[1]! + ((d[o + 1]! * keep) >> 8);
          d[o + 2] = c[2]! + ((d[o + 2]! * keep) >> 8);
          d[o + 3] = c[3]! + ((d[o + 3]! * keep) >> 8);
        }
      }
    }
  }
}

/** Opens a mask with one of its fills: each sample of the rectangles at count `n` goes to `n` + 1. The fills of a
 *  mask thus add up as a union. */
export function maskUp(t: Samples, rects: Float32Array, tx: number, ty: number, n: number) {
  const mk = t.masks;
  for (let i = 0; i < rects.length; i += 4) {
    if (!rect(t, rects, i, tx, ty)) continue;
    for (let y = R[1]!; y < R[3]!; y++) {
      for (let x = R[0]!, j = t.index(x, y); x < R[2]!; x++, j++) if (mk[j] === n) mk[j] = n + 1;
    }
  }
}

/** Closes the innermost mask (`level` open): each sample at that count goes one down. */
export function maskDown(t: Samples, level: number) {
  const mk = t.masks, n = t.stride * t.h * SS;
  for (let j = 0; j < n; j++) if (mk[j] === level) mk[j] = level - 1;
}

/** Fills the samples whose centre is inside box x0..x1, y0..y1 (frame samples, not whole) with the premultiplied
 *  colour `c`, over them in bytes, with no mask: the stage colour. */
export function fillBox(t: Samples, x0: number, y0: number, x1: number, y1: number, c: Int32Array) {
  const X0 = Math.max(Math.ceil(x0 - 0.5), t.cx0), Y0 = Math.max(Math.ceil(y0 - 0.5), t.cy0);
  const X1 = Math.min(Math.ceil(x1 - 0.5), t.cx1), Y1 = Math.min(Math.ceil(y1 - 0.5), t.cy1);
  const d = t.data, keep = 256 - c[3]!;
  for (let y = Y0; y < Y1; y++) {
    for (let x = X0, o = t.index(x, y) * 4; x < X1; x++, o += 4) {
      for (let n = 0; n < 4; n++) d[o + n] = c[n]! + ((d[o + n]! * keep) >> 8);
    }
  }
}

// ------------------------------------------------------------ colour transforms

const f32 = Math.fround;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** A colour transform as the span code of Flash Player holds it: the factors in 1/256 (`m`) and the adds in bytes
 *  (`add`), r g b a. */
export class CxBytes {
  readonly m = new Int32Array(4);
  readonly add = new Int32Array(4);
  set(cx: ColorTransform | undefined): this {
    const t = cx ?? { rm: 1, gm: 1, bm: 1, am: 1, ra: 0, ga: 0, ba: 0, aa: 0 };
    this.m[0] = Math.floor(t.rm * 256 + 0.5); this.m[1] = Math.floor(t.gm * 256 + 0.5);
    this.m[2] = Math.floor(t.bm * 256 + 0.5); this.m[3] = Math.floor(t.am * 256 + 0.5);
    this.add[0] = Math.floor(t.ra + 0.5); this.add[1] = Math.floor(t.ga + 0.5);
    this.add[2] = Math.floor(t.ba + 0.5); this.add[3] = Math.floor(t.aa + 0.5);
    return this;
  }
}

/** A transform that only multiplies alpha, by `fade` / 256: each premultiplied byte * fade >> 8 (measured). */
export function faded(q: Int32Array, fade: number) {
  for (let n = 0; n < 4; n++) q[n] = (q[n]! * fade) >> 8;
}

/** The float path of the span code of Flash Player on the premultiplied bytes `q` (CX `cxFloat` of glsl.ts): the
 *  colour unpremultiplied with the rcpps values of rcpps.ts, in 32-bit floats, each result truncated. */
export function cxFloat(q: Int32Array, t: CxBytes) {
  const A = q[3]!, m = t.m, add = t.add;
  const na = clamp(f32(f32(A * f32(m[3]! / 256)) + add[3]!), 0, 255);
  if (A === 0 || na <= 0) { q.fill(0); return; }
  const r = RCPPS[A]!, k = f32(na * f32(1 / 255));
  for (let n = 0; n < 3; n++) {
    const v = clamp(f32(f32(f32(q[n]! * r) * f32(m[n]! / 256)) + add[n]!), 0, 255);
    q[n] = Math.floor(f32(v * k));
  }
  q[3] = Math.floor(na);
}

/** The table path of the span code of Flash Player: byte tables (i * m >> 8) + add, clamped. The colour is
 *  unpremultiplied with 0xff00 / a first and multiplied by (alpha + 1) >> 8 last. */
function cxTable(q: Int32Array, t: CxBytes) {
  const A = q[3]!, m = t.m, add = t.add;
  const at = A === 0 ? 0 : clamp(((A * m[3]!) >> 8) + add[3]!, 0, 255);
  if (at === 0) { q.fill(0); return; }
  for (let n = 0; n < 3; n++) {
    const pc = A < 255 ? ((q[n]! * Math.floor(65280 / A)) >> 8) & 255 : q[n]!;
    q[n] = (clamp(((pc * m[n]!) >> 8) + add[n]!, 0, 255) * (at + 1)) >> 8;
  }
  q[3] = at;
}

/** An opaque bitmap under a transform that keeps alpha 255: byte * m >> 8 plus the add, clamped, as a solid colour
 *  (measured). */
function cxOpaque(q: Int32Array, t: CxBytes) {
  for (let n = 0; n < 3; n++) q[n] = clamp(((q[n]! * t.m[n]!) >> 8) + t.add[n]!, 0, 255);
  q[3] = 255;
}

// ------------------------------------------------------------ paints

/** One colour (premultiplied bytes, `solidColor` of gradient.ts). */
export class SolidPaint extends Paint {
  set(r: number, g: number, b: number, a: number): this {
    this.c[0] = r; this.c[1] = g; this.c[2] = b; this.c[3] = a;
    return this;
  }
  at() {}
}

/** A gradient: a ramp of 257 premultiplied colours (gradient.ts). A px takes the ramp index of its top left corner
 *  (FRAG_PAINT `gradientColor`). */
export class GradientPaint extends Paint {
  /** 1 linear, 2 radial without a focal point and with spread pad, 3 the other radial gradients. */
  kind = 1;
  /** 0 pad, 1 reflect, 2 repeat (SPREADS of format/shape.ts). */
  spread = 0;
  /** The focal point (`focalPoint` of gradient.ts). */
  focal = 0;
  ramp: Uint8Array = new Uint8Array(0);
  /** Frame samples to the gradient square (-1..1). */
  ia = 1; ib = 0; ic = 0; id = 1; itx = 0; ity = 0;

  at(X: number, Y: number) {
    const x = X * SS, y = Y * SS;
    const px = this.ia * x + this.ic * y + this.itx, py = this.ib * x + this.id * y + this.ity;
    let v: number;
    if (this.kind === 1) v = Math.floor((px + 1) * 128 + 0.001);
    else if (this.kind === 2) v = Math.floor(Math.min(256, 256 * Math.sqrt(Math.max(px * px + py * py, RADIAL_FLOOR))) + 0.5);
    else {
      const f = this.focal, k = 1 / (1 - f * f), xf = px - f, b = xf * f * k;
      v = Math.floor((b + Math.sqrt((xf * xf + py * py) * k + b * b)) * 256 + 0.5);
    }
    const i = this.spread === 0 ? clamp(v, 0, 256) : (this.spread === 1 && (v & 256) !== 0 ? ~v : v) & 255;
    const r = this.ramp;
    this.c[0] = r[i * 4]!; this.c[1] = r[i * 4 + 1]!; this.c[2] = r[i * 4 + 2]!; this.c[3] = r[i * 4 + 3]!;
  }
}

/** A bitmap fill as Flash Player draws it (bitmap.ts, FRAG_PAINT `bitmapColor`), or a picture of the renderer
 *  (`mixing` 0: an edit text, a video frame) sampled at the px centre. */
export class BitmapPaint extends Paint {
  /** The texels, `w` x `h`: premultiplied bytes when `pm`, else straight bytes. */
  data: Uint8Array | Uint8ClampedArray = new Uint8Array(0);
  w = 1;
  h = 1;
  pm = true;
  repeat = false;
  /** A fill that does not repeat continues the texels of the bitmap edge to the outside. */
  edge = false;
  smoothing = false;
  /** 0 floats at the px centre (a picture), 1 across first, 2 down first (the 16.16 numbers of `bitmapPlace`). */
  mixing = 0;
  /** du/dx, dv/dx, du/dy, dv/dy and the start, 16.16 (`bitmapPlace`). */
  readonly steps = new Int32Array(4);
  readonly start = new Int32Array(2);
  /** `bitmapRim` of bitmap.ts, or 0. */
  rim = 0;
  /** Mixing 0: frame samples to texels. */
  ia = 1; ib = 0; ic = 0; id = 1; itx = 0; ity = 0;
  /** `fadeOf` of geom.ts, or 0. */
  fade = 0;
  /** `cxPath` of geom.ts: 0 none, 1 the float and table paths, 2 an opaque bitmap that keeps alpha 255. */
  cxf = 0;
  readonly cx = new CxBytes();
  /** The span runs of the frame (spans.ts `float`, `runsW` px a row), or null: then no px takes the table path. */
  runs: Uint8Array | null = null;
  runsW = 0;
  /** Four texels of a mix, 4 bytes each. */
  private T = new Int32Array(16);

  /** The byte offset of texel (x, y) in `data` under the repeat and edge rules; -1 outside the bitmap. */
  private idx(x: number, y: number): number {
    const w = this.w, h = this.h;
    if (this.repeat) { x = ((x % w) + w) % w; y = ((y % h) + h) % h; }
    else if (this.edge) { x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1); }
    else if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    return (y * w + x) * 4;
  }

  /** The premultiplied bytes of texel (x, y) into `out` at `o`. */
  private bytes(x: number, y: number, out: Int32Array, o: number) {
    const k = this.idx(x, y), d = this.data;
    if (k < 0) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; return; }
    const a = d[k + 3]!;
    if (this.pm) { out[o] = d[k]!; out[o + 1] = d[k + 1]!; out[o + 2] = d[k + 2]!; }
    else { out[o] = Math.round((d[k]! * a) / 255); out[o + 1] = Math.round((d[k + 1]! * a) / 255); out[o + 2] = Math.round((d[k + 2]! * a) / 255); }
    out[o + 3] = a;
  }

  /** Adds texel (x, y) premultiplied, as floats 0..1, times weight `w` to `fc` (a picture: mixing 0). */
  private addFloat(x: number, y: number, w: number) {
    const k = this.idx(x, y), d = this.data, fc = this.fc;
    if (k < 0) return;
    const a = d[k + 3]! / 255, p = this.pm ? 1 / 255 : a / 255;
    fc[0] += d[k]! * p * w; fc[1] += d[k + 1]! * p * w; fc[2] += d[k + 2]! * p * w; fc[3] += a * w;
  }
  private fc = new Float64Array(4);

  /** The texel of a picture for the px centre: frame sample (x, y), in floats (FRAG_PAINT `bitmapTexel`, mixing 0),
   *  into `c` as bytes. */
  private picture(x: number, y: number) {
    const px = this.ia * x + this.ic * y + this.itx, py = this.ib * x + this.id * y + this.ity, fc = this.fc;
    fc.fill(0);
    if (this.smoothing) {
      const fx = px - 0.5, fy = py - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      this.addFloat(ix, iy, (1 - tx) * (1 - ty));
      this.addFloat(ix + 1, iy, tx * (1 - ty));
      this.addFloat(ix, iy + 1, (1 - tx) * ty);
      this.addFloat(ix + 1, iy + 1, tx * ty);
    } else this.addFloat(Math.floor(px), Math.floor(py), 1);
    for (let n = 0; n < 4; n++) this.c[n] = Math.floor(fc[n]! * 255 + 0.5);
  }

  /** A px of a smooth fill that does not repeat whose texel is on the edge of the bitmap or outside it (`bitmapRim`,
   *  FRAG_PAINT `rimTexel`), at 16.16 place (u, v), into `c`. */
  private rimTexel(u: number, v: number) {
    const c = this.c, T = this.T, w = this.w, h = this.h;
    if (this.rim === 1) {
      const fx = (u >> 8) & 255, fy = (v >> 8) & 255;
      const ix = clamp(u >> 16, 0, w - 1), iy = clamp(v >> 16, 0, h - 1), jx = clamp((u >> 16) + 1, 0, w - 1), jy = clamp((v >> 16) + 1, 0, h - 1);
      const w00 = ((256 - fx) * (256 - fy)) >> 8, w01 = ((256 - fx) * fy) >> 8, w10 = (fx * (256 - fy)) >> 8, w11 = 256 - w00 - w01 - w10;
      this.bytes(ix, iy, T, 0); this.bytes(jx, iy, T, 4); this.bytes(ix, jy, T, 8); this.bytes(jx, jy, T, 12);
      for (let n = 0; n < 4; n++) c[n] = (T[n]! * w00 + T[4 + n]! * w10 + T[8 + n]! * w01 + T[12 + n]! * w11) >> 8;
      return;
    }
    const s = this.steps, ex = Math.max(Math.abs(s[0]!), Math.abs(s[2]!)), ey = Math.max(Math.abs(s[1]!), Math.abs(s[3]!));
    const ue = (u + ex) | 0, ve = (v + ey) | 0;
    const lx = u >> 16, ly = v >> 16, hx = ue >> 16, hy = ve >> 16;
    const f0x = 255 - ((u >> 8) & 255), f0y = 255 - ((v >> 8) & 255), f1x = (ue >> 8) & 255, f1y = (ve >> 8) & 255;
    let r = 0, g = 0, b = 0, a = 0, total = 0;
    for (let y = Math.max(ly, 0); y <= Math.min(hy, h - 1); y++) {
      for (let x = Math.max(lx, 0); x <= Math.min(hx, w - 1); x++) {
        this.bytes(x, y, T, 0);
        if (T[3] === 0 && this.rim === 2) continue;
        const wx = x === lx ? f0x : x === hx ? f1x : 256;
        const wt = y === ly ? (wx * f0y) >> 8 : y === hy ? (wx * f1y) >> 8 : wx;
        r += T[0]! * wt; g += T[1]! * wt; b += T[2]! * wt; a += T[3]! * wt;
        total += wt;
      }
    }
    if (a !== 0) {
      if (total < 65536) {
        // 32-bit unsigned products, as the shader has them
        const k = Math.floor(16777216 / total);
        c[0] = ((Math.imul(r, k) >>> 0) >>> 24) & 255; c[1] = ((Math.imul(g, k) >>> 0) >>> 24) & 255;
        c[2] = ((Math.imul(b, k) >>> 0) >>> 24) & 255; c[3] = ((Math.imul(a, k) >>> 0) >>> 24) & 255;
      } else {
        c[0] = Math.trunc(r / total); c[1] = Math.trunc(g / total); c[2] = Math.trunc(b / total); c[3] = Math.trunc(a / total);
      }
      return;
    }
    if (total !== 0 && this.rim === 3) { c.fill(0); return; }
    this.bytes(clamp(lx, 0, w - 1), clamp(ly, 0, h - 1), c, 0);
  }

  at(X: number, Y: number) {
    const c = this.c, T = this.T;
    if (this.mixing === 0) this.picture((X + 0.5) * SS, (Y + 0.5) * SS);
    else {
      // 32-bit integers that wrap, as the shader has them
      const s = this.steps;
      const u = (Math.imul(X, s[0]!) + Math.imul(Y, s[2]!) + this.start[0]!) | 0, v = (Math.imul(X, s[1]!) + Math.imul(Y, s[3]!) + this.start[1]!) | 0;
      const ix = u >> 16, iy = v >> 16;
      if (this.rim !== 0 && !(ix > 0 && iy > 0 && ix < this.w - 1 && iy < this.h - 1)) this.rimTexel(u, v);
      else if (!this.smoothing) this.bytes(ix, iy, c, 0);
      else {
        this.bytes(ix, iy, T, 0); this.bytes(ix + 1, iy, T, 4); this.bytes(ix, iy + 1, T, 8); this.bytes(ix + 1, iy + 1, T, 12);
        const fx = (u >> 8) & 255, fy = (v >> 8) & 255;
        for (let n = 0; n < 4; n++) {
          const a = T[n]!, b = T[4 + n]!, d = T[8 + n]!, e = T[12 + n]!;
          // MIX8 of glsl.ts: two texels at a time, weights of 8 bits
          if (this.mixing === 1) {
            const top = a + (((b - a) * fx) >> 8), low = d + (((e - d) * fx) >> 8);
            c[n] = top + (((low - top) * fy) >> 8);
          } else {
            const left = a + (((d - a) * fy) >> 8), right = b + (((e - b) * fy) >> 8);
            c[n] = left + (((right - left) * fx) >> 8);
          }
        }
      }
    }
    if (this.fade > 0) faded(c, this.fade);
    else if (this.cxf === 2) cxOpaque(c, this.cx);
    else if (this.cxf === 1) {
      const r = this.runs, j = Y * this.runsW + X;
      if (r && X >= 0 && X < this.runsW && j >= 0 && j < r.length && r[j] === 0) cxTable(c, this.cx);
      else cxFloat(c, this.cx);
    }
  }
}

/** A text bitmap of saffron.ts on the device px grid: its colour and the density of each channel of each px. Its
 *  texel (0, 0) is device px (`x`, `y`) of the frame. */
export class TextPaint extends Paint {
  data: Uint8ClampedArray = new Uint8ClampedArray(0);
  dens: Uint8ClampedArray = new Uint8ClampedArray(0);
  w = 0;
  h = 0;
  x = 0;
  y = 0;
  override density = new Int32Array(4);
  at(X: number, Y: number) {
    const qx = X - this.x, qy = Y - this.y, c = this.c, k = this.density;
    if (qx < 0 || qy < 0 || qx >= this.w || qy >= this.h) { c.fill(0); k.fill(0); return; }
    const o = (qy * this.w + qx) * 4;
    for (let n = 0; n < 4; n++) { c[n] = this.data[o + n]!; k[n] = this.dens[o + n]!; }
  }
}


// ------------------------------------------------------------ groups

/** A blend mode over an opaque byte `d` with the premultiplied byte `p` and alpha `a` of a group, as Flash Player
 *  blends (FRAG_COMP `flashBlend`, measured): ((255 - a) * d + a * B(d, p / a)) / 255, rounded down. The high branch
 *  of overlay and hardlight is 1 lower when the result is whole. Subtract is d - p, clamped. */
function flashBlend(mode: number, d: number, p: number, a: number): number {
  if (mode === SUBTRACT) return Math.max(d - p, 0);
  let n = (255 - a) * d;
  if (mode === 1) n += d * p;
  else if (mode === 2) n += a * d + 255 * p - d * p;
  else if (mode === 3) n += Math.max(a * d, 255 * p);
  else if (mode === 4) n += Math.min(a * d, 255 * p);
  else if (mode === 5) n += Math.abs(a * d - 255 * p);
  else if (mode === INVERT) n += a * (255 - d);
  else n += (mode === OVERLAY ? 2 * d <= 255 : 2 * p <= a) ? 2 * d * p : 255 * a - 2 * (255 - d) * (a - p) - 1;
  return clamp(Math.trunc(n / 255), 0, 255);
}

/** A blend mode on straight colour 0..1 (`b` below, `s` the group), as the separable modes of Canvas2D: for a
 *  target with alpha (FRAG_COMP `blendOf`). */
function blendOf(mode: number, b: number, s: number): number {
  if (mode === 1) return b * s;
  if (mode === 2) return b + s - b * s;
  if (mode === 3) return Math.max(b, s);
  if (mode === 4) return Math.min(b, s);
  if (mode === 5) return Math.abs(b - s);
  if (mode === SUBTRACT) return Math.max(b - s, 0);
  if (mode === INVERT) return 1 - b;
  // hard light of (base, source); overlay is hard light with the two swapped
  const [x, y] = mode === OVERLAY ? [s, b] : [b, s];
  return y < 0.5 ? x * 2 * y : x + (2 * y - 1) - x * (2 * y - 1);
}

const S = new Int32Array(4);

/** Composites group buffer `src` onto `dst` inside box x0..x1, y0..y1 (frame samples) where the mask count of `dst`
 *  is `level`: the colour transform of the group (`fade`, else the float path when `cx` is set), then blend mode
 *  `mode` (glsl.ts `BLEND_MODE`), in bytes as FRAG_COMP does it. */
export function composite(dst: Samples, src: Samples, x0: number, y0: number, x1: number, y1: number, level: number, mode: number, fade: number, cx: CxBytes | null) {
  x0 = Math.max(x0, dst.cx0, src.x * SS); y0 = Math.max(y0, dst.cy0, src.y * SS);
  x1 = Math.min(x1, dst.cx1, (src.x + src.w) * SS); y1 = Math.min(y1, dst.cy1, (src.y + src.h) * SS);
  const d = dst.data, s = src.data, mk = dst.masks;
  for (let y = y0; y < y1; y++) {
    for (let x = x0, j = dst.index(x0, y), k = src.index(x0, y) * 4; x < x1; x++, j++, k += 4) {
      if (mk[j] !== level) continue;
      S[0] = s[k]!; S[1] = s[k + 1]!; S[2] = s[k + 2]!; S[3] = s[k + 3]!;
      if (fade > 0) faded(S, fade);
      else if (cx) cxFloat(S, cx);
      const o = j * 4;
      if (mode === ADD) {
        for (let n = 0; n < 4; n++) d[o + n] = Math.min(255, S[n]! + d[o + n]!);
      } else if (mode === 0) {
        const keep = 256 - S[3]!;
        for (let n = 0; n < 4; n++) d[o + n] = S[n]! + ((d[o + n]! * keep) >> 8);
      } else if (d[o + 3] === 255) {
        for (let n = 0; n < 3; n++) d[o + n] = flashBlend(mode, d[o + n]!, S[n]!, S[3]!);
      } else {
        const sa = S[3]! / 255, da = d[o + 3]! / 255;
        for (let n = 0; n < 3; n++) {
          const sc = S[n]! / 255, dc = d[o + n]! / 255;
          const B = blendOf(mode, da > 0 ? dc / da : 0, sa > 0 ? sc / sa : 0);
          d[o + n] = Math.round(clamp(sc * (1 - da) + dc * (1 - sa) + sa * da * B, 0, 1) * 255);
        }
        d[o + 3] = Math.round(clamp(sa + da - sa * da, 0, 1) * 255);
      }
    }
  }
}

/** A Flash colour matrix (4 x 5, offsets in bytes) on the premultiplied px `p` (4 bytes each, `n` of them, at
 *  stride `step` bytes), in floats on straight colour, as the GPU renderer runs it (MATRIX_FRAG). */
function colorMatrix(p: Uint8ClampedArray, n: number, m: readonly number[]) {
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    const a = p[o + 3]! / 255, k = a > 0 ? 1 / (255 * a) : 0;
    const r = p[o]! * k, g = p[o + 1]! * k, b = p[o + 2]! * k;
    const oa = clamp(m[15]! * r + m[16]! * g + m[17]! * b + m[18]! * a + m[19]! / 255, 0, 1);
    for (let c = 0; c < 3; c++) p[o + c] = Math.round(clamp(m[c * 5]! * r + m[c * 5 + 1]! * g + m[c * 5 + 2]! * b + m[c * 5 + 3]! * a + m[c * 5 + 4]! / 255, 0, 1) * oa * 255);
    p[o + 3] = Math.round(oa * 255);
  }
}

/** Runs filter list `list` on group buffer `g` (the whole box), at `s` device px a stage px, as the GPU renderer
 *  runs it (gpufilter.ts): a blur, a glow or a drop shadow works on the bitmap of the group (whole px, the mean of the
 *  samples in bytes, filter.ts), a colour matrix on what is there (samples or px). The result is in every sample of
 *  its px. Adds the kinds that it does not run to `failed`. */
export function groupFilters(g: Samples, list: Filter[], s: number, failed: Set<string>) {
  const n = g.w * g.h;
  let px: Uint8ClampedArray | null = null, planes: Uint8Array[] | null = null;
  /** The bitmap of the group as 4 planes. */
  const bitmap = (): Uint8Array[] => {
    if (planes) return planes;
    const p = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)];
    if (!px) {
      px = new Uint8ClampedArray(n * 4);
      for (let Y = 0; Y < g.h; Y++) for (let X = 0; X < g.w; X++) g.mean(X, Y, px, (Y * g.w + X) * 4);
    }
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) p[c]![i] = px[i * 4 + c]!;
    planes = p;
    return p;
  };
  for (const f of list) {
    switch (f.type) {
      case 'blur': {
        const p = bitmap();
        for (let c = 0; c < 4; c++) p[c] = boxBlur(p[c]!, g.w, g.h, blurWidth(f.blurX, s), blurWidth(f.blurY, s), f.passes);
        break;
      }
      case 'glow': case 'dropShadow':
        shadowPlanes(bitmap(), g.w, g.h, f, s);
        break;
      case 'colorMatrix':
        if (planes) {
          const p: Uint8Array[] = planes;
          px ??= new Uint8ClampedArray(n * 4);
          for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) px[i * 4 + c] = p[c]![i]!;
          colorMatrix(px, n, f.matrix);
          planes = null;
        } else if (px) colorMatrix(px, n, f.matrix);
        else colorMatrix(g.data, g.stride * g.h * SS, f.matrix);
        break;
      default:
        failed.add(f.type);
    }
  }
  if (planes) {
    const p: Uint8Array[] = planes;
    px ??= new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) px[i * 4 + c] = p[c]![i]!;
  }
  if (px) g.spread(px);
}

// ------------------------------------------------------------ 3D pictures

/** Maps the flat picture of a perspective object into `dst` inside box x0..x1, y0..y1 (frame samples), as Flash
 *  Player maps the bitmap of a 3D object (WARP_FRAG of glsl.ts): `pic` holds the picture px (premultiplied bytes, the
 *  mean of their samples), `pw` x `ph`. `inv` (row-major 3 x 3) maps frame samples to picture px, projective. A device
 *  px takes the place of its top left corner, where the corners of the picture are the centres of its corner px, and
 *  mixes 4 picture px down first with weights of 8 bits. Only the samples inside the picture take the colour. */
export function warp(dst: Samples, pic: Uint8ClampedArray, pw: number, ph: number, inv: readonly number[], x0: number, y0: number, x1: number, y1: number) {
  x0 = Math.max(x0, dst.cx0); y0 = Math.max(y0, dst.cy0); x1 = Math.min(x1, dst.cx1); y1 = Math.min(y1, dst.cy1);
  if (x1 <= x0 || y1 <= y0) return;
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = inv as [number, number, number, number, number, number, number, number, number];
  const d = dst.data, T = new Int32Array(16), c = new Int32Array(4);
  const texel = (x: number, y: number, o: number) => {
    if (x < 0 || y < 0 || x >= pw || y >= ph) { T[o] = T[o + 1] = T[o + 2] = T[o + 3] = 0; return; }
    const k = (y * pw + x) * 4;
    T[o] = pic[k]!; T[o + 1] = pic[k + 1]!; T[o + 2] = pic[k + 2]!; T[o + 3] = pic[k + 3]!;
  };
  for (let Y = Math.floor(y0 / SS); Y * SS < y1; Y++) {
    for (let X = Math.floor(x0 / SS); X * SS < x1; X++) {
      const cx = X * SS, cy = Y * SS, qz = h6 * cx + h7 * cy + h8;
      const tx = clamp((((h0 * cx + h1 * cy + h2) / qz) * (pw - 1)) / pw, 0, pw - 1), ty = clamp((((h3 * cx + h4 * cy + h5) / qz) * (ph - 1)) / ph, 0, ph - 1);
      const u = Math.floor(tx * 65536), v = Math.floor(ty * 65536), ix = u >> 16, iy = v >> 16, fx = (u >> 8) & 255, fy = (v >> 8) & 255;
      texel(ix, iy, 0); texel(ix + 1, iy, 4); texel(ix, iy + 1, 8); texel(ix + 1, iy + 1, 12);
      for (let n = 0; n < 4; n++) {
        const left = T[n]! + (((T[8 + n]! - T[n]!) * fy) >> 8), right = T[4 + n]! + (((T[12 + n]! - T[4 + n]!) * fy) >> 8);
        c[n] = left + (((right - left) * fx) >> 8);
      }
      for (let sy = Math.max(cy, y0); sy < Math.min(cy + SS, y1); sy++) {
        for (let sx = Math.max(cx, x0); sx < Math.min(cx + SS, x1); sx++) {
          const px = sx + 0.5, py = sy + 0.5, w = h6 * px + h7 * py + h8;
          if (!(w > 0)) continue;
          const u2 = (h0 * px + h1 * py + h2) / w, v2 = (h3 * px + h4 * py + h5) / w;
          if (u2 < 0 || v2 < 0 || u2 >= pw || v2 >= ph) continue;
          const o = dst.index(sx, sy) * 4;
          d[o] = c[0]!; d[o + 1] = c[1]!; d[o + 2] = c[2]!; d[o + 3] = c[3]!;
        }
      }
    }
  }
}
