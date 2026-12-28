// The CPU raster of the Canvas2D renderer (draw.ts). It follows the byte rules of the GPU renderer (gpu.ts and the
// shaders of glsl.ts) on buffers of premultiplied bytes, so the two renderers draw the same px:
// - A buffer holds the sample grid of Flash Player: SS x SS samples a device px, as a target of the GPU renderer. A
//   fill or a line covers the samples that scan.ts finds (rectangles of samples). A paint draws only the samples that
//   all open masks cover (the stencil count of gpu.ts).
// - A paint takes one colour for each device px (a solid colour, a gradient ramp index, a bitmap texel, a text px) and
//   blends it over each covered sample in bytes: s + ((d * (256 - s.a)) >> 8), as Flash Player blends.
// - A px of the frame is the mean of its samples in bytes, rounded down.
// - A group composites its buffer onto the buffer below with its colour transform and blend mode, in bytes.
// Most px of a frame have one colour in all their samples: only the px on the edges of shapes do not. So a buffer holds
// one colour a px, and the samples of a px only where they differ (`Samples`). A fill then works on whole px inside its
// edges, with the same result as sample by sample.
// docs/RENDERING.md has the rules.
import type { ColorTransform, Filter } from './format/doc';
import { boxBlur, blurWidth, shadowPlanes } from './filter';
import { FLASH_GRID as SS } from './geom';
import { RADIAL_FLOOR } from './gradient';
import { RCPPS } from './rcpps';

/** The blend mode codes of FRAG_COMP (glsl.ts `BLEND_MODE`): 0 normal (a layer), 8 add, the others read the target. */
const ADD = 8, SUBTRACT = 9, INVERT = 10, OVERLAY = 6;

// A colour is 4 premultiplied bytes in one 32-bit integer: r in the low byte, then g, b and a. This is the order of the
// bytes of an ImageData on every machine that runs a browser (little-endian).
// The samples of a px are the bits of a 16-bit number: bit j * SS + i is sample i across, j down.

/** Samples a px, and the bits of all of them. */
const N = SS * SS, ALL = 0xffff;
/** The bits of the samples i0 to i1 - 1 of a row, and the bit of the first sample of the rows j0 to j1 - 1, by the two
 *  bounds (i0 * 8 + i1). */
const ACROSS = new Int32Array(64), DOWN = new Int32Array(64);
for (let a = 0; a <= SS; a++) for (let b = a; b <= SS; b++) {
  for (let k = a; k < b; k++) { ACROSS[a * 8 + b]! |= 1 << k; DOWN[a * 8 + b]! |= 1 << (k * SS); }
}

const pack = (r: number, g: number, b: number, a: number) => r | (g << 8) | (b << 16) | (a << 24);

/** Colour `c` over `d` in bytes: c + ((d * keep) >> 8), `keep` 256 - alpha of `c`. Two channels at a time: no channel
 *  of `c` is over its alpha, so no sum is over 255. */
function over(c: number, d: number, keep: number): number {
  return (c + (((Math.imul(d & 0xff00ff, keep) >>> 8) & 0xff00ff) | (Math.imul((d >>> 8) & 0xff00ff, keep) & 0xff00ff00))) | 0;
}

/** A buffer of samples: premultiplied RGBA bytes for each sample, over a box of whole device px of the frame. A px whose
 *  samples have one colour holds it in `px`. Any other px has a block of SS x SS colours in `pool`. The arrays grow and
 *  are never made again for a smaller box. */
export class Samples {
  /** The box in device px of the frame: left, top, width, height. */
  x = 0;
  y = 0;
  w = 0;
  h = 0;
  /** The colour of each px without a block. */
  px = new Int32Array(0);
  /** The block of each px: its samples are `pool[block * N]` and on. 0: no block. */
  blocks = new Int32Array(0);
  pool = new Int32Array(0);
  /** The first block that no px had yet, and the list of the blocks that came back (each holds the next one). */
  private top = 1;
  private free = 0;
  /** The samples that the paint in hand covers (`mark`). All 0 between two paints. */
  bits = new Uint16Array(0);
  /** The samples that all open masks cover, by the count of the open masks (from 1). */
  masks: Uint16Array[] = [];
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
    const n = this.w * this.h;
    if (this.px.length < n) {
      this.px = new Int32Array(n);
      this.blocks = new Int32Array(n);
      this.bits = new Uint16Array(n);
    } else {
      this.px.fill(0, 0, n);
      this.blocks.fill(0, 0, n);
    }
    this.top = 1;
    this.free = 0;
    this.clip(-Infinity, -Infinity, Infinity, Infinity);
  }

  /** Sets the clip to box x0..x1, y0..y1 (frame samples) inside the buffer. */
  clip(x0: number, y0: number, x1: number, y1: number) {
    this.cx0 = Math.max(x0, this.x * SS);
    this.cy0 = Math.max(y0, this.y * SS);
    this.cx1 = Math.min(x1, (this.x + this.w) * SS);
    this.cy1 = Math.min(y1, (this.y + this.h) * SS);
  }

  /** Clears the px of box x0..x1, y0..y1 (frame samples, whole px) inside the buffer: no colour. */
  clear(x0: number, y0: number, x1: number, y1: number) {
    const X0 = Math.max(x0 / SS - this.x, 0), Y0 = Math.max(y0 / SS - this.y, 0);
    const X1 = Math.min(x1 / SS - this.x, this.w), Y1 = Math.min(y1 / SS - this.y, this.h);
    for (let Y = Y0; Y < Y1; Y++) for (let p = Y * this.w + X0, e = Y * this.w + X1; p < e; p++) this.flat(p, 0);
  }

  /** Gives px `p` colour `c` in all its samples. */
  flat(p: number, c: number) {
    const b = this.blocks[p]!;
    if (b) {
      this.pool[b * N] = this.free;
      this.free = b;
      this.blocks[p] = 0;
    }
    this.px[p] = c;
  }

  /** The index in `pool` of the samples of px `p`. A px without a block gets one, with its colour in all samples.
   *  `pool` can be a new array after this. */
  split(p: number): number {
    let b = this.blocks[p]!;
    if (b) return b * N;
    b = this.free;
    if (b) this.free = this.pool[b * N]!;
    else {
      b = this.top++;
      if (this.top * N > this.pool.length) {
        const t = new Int32Array(Math.max(this.pool.length * 2, 4096 * N));
        t.set(this.pool);
        this.pool = t;
      }
    }
    this.blocks[p] = b;
    const c = this.px[p]!, pool = this.pool, o = b * N;
    for (let k = o; k < o + N; k++) pool[k] = c;
    return o;
  }

  /** Puts straight RGBA px (`rgba`, the px of the box, as `getImageData` gives them) into every sample of their px,
   *  premultiplied. */
  load(rgba: Uint8ClampedArray) {
    const n = this.w * this.h, src = new Int32Array(rgba.buffer, rgba.byteOffset, n), px = this.px;
    for (let p = 0; p < n; p++) {
      const v = src[p]!, a = v >>> 24;
      px[p] = a === 255 ? v : a === 0 ? 0 : pack(Math.round(((v & 255) * a) / 255), Math.round((((v >> 8) & 255) * a) / 255), Math.round((((v >> 16) & 255) * a) / 255), a);
    }
    this.blocks.fill(0, 0, n);
    this.top = 1;
    this.free = 0;
  }

  /** The mean of the samples of px `p` in bytes, rounded down (premultiplied). */
  mean(p: number): number {
    const b = this.blocks[p]!;
    if (!b) return this.px[p]!;
    const pool = this.pool, o = b * N;
    let rb = 0, ga = 0;
    for (let k = o; k < o + N; k++) {
      const s = pool[k]!;
      rb += s & 0xff00ff;
      ga += (s >>> 8) & 0xff00ff;
    }
    return ((rb >>> 4) & 0xff00ff) | (((ga >>> 4) & 0xff00ff) << 8);
  }

  /** Gives every sample of each px the premultiplied colour of the planes `p` (r, g, b, a; the px of the box). */
  spread(p: Uint8Array[]) {
    const [r, g, b, a] = p as [Uint8Array, Uint8Array, Uint8Array, Uint8Array], px = this.px, n = this.w * this.h;
    for (let i = 0; i < n; i++) px[i] = pack(r[i]!, g[i]!, b[i]!, a[i]!);
    this.blocks.fill(0, 0, n);
    this.top = 1;
    this.free = 0;
  }

  /** The px of the box as straight RGBA bytes for `putImageData`: the mean of the samples, alpha divided out. */
  straight(out: Uint8ClampedArray) {
    const n = this.w * this.h, dst = new Int32Array(out.buffer, out.byteOffset, n), { px, blocks } = this;
    dst.set(px.length === n ? px : px.subarray(0, n));
    for (let p = nextBlock(blocks, 0, n); p < n; p = nextBlock(blocks, p + 1, n)) dst[p] = this.mean(p);
    for (let p = 0; p < n; p++) {
      const v = dst[p]!, a = v >>> 24;
      if (a === 255) continue;
      dst[p] = a === 0 ? 0 : pack(
        Math.min(255, Math.round(((v & 255) * 255) / a)), Math.min(255, Math.round((((v >> 8) & 255) * 255) / a)),
        Math.min(255, Math.round((((v >> 16) & 255) * 255) / a)), a,
      );
    }
  }
}

/** The px rows that the last `mark` touched (y0 inclusive, y1 exclusive), and the px of each row (first inclusive, last
 *  exclusive). */
let markY0 = 0, markY1 = 0;
let firsts = new Int32Array(0), lasts = new Int32Array(0);
/** The core of each row: a stretch of whole px (first inclusive, last exclusive) that the marks leave out. It is empty
 *  when both are 0. `coreRows`: the sample rows that it has so far. */
let coreA = new Int32Array(0), coreB = new Int32Array(0), coreRows = new Int32Array(0);
/** The least px of a core. */
const CORE = 16;

/** The first sample of all rows of a px (`DOWN`). */
const WHOLE = 0x1111;

/** Adds the samples `m` to the marks of the px a to b - 1. */
function orBits(bits: Uint16Array, a: number, b: number, m: number) {
  if (m === ALL && b - a > 16) bits.fill(ALL, a, b);
  else for (let p = a; p < b; p++) bits[p]! |= m;
}

/** Marks the samples of the rectangles `rects` (scan.ts: x0, y0, x1, y1) moved by `tx`, `ty` and cut to the clip of `t`
 *  in `bits`, a plane of `t` with one 16-bit number a px. Sets the rows and the px of them that hold the marks.
 *  `cores`: the long stretch of whole px in the middle of a row, where all its sample rows are covered, becomes the
 *  core of the row and gets no marks. A large shape then costs a paint its edges and one fill a row. */
function mark(t: Samples, bits: Uint16Array, rects: Float32Array, tx: number, ty: number, cores: boolean) {
  const h = t.h, w = t.w;
  if (firsts.length < h) {
    firsts = new Int32Array(h); lasts = new Int32Array(h);
    coreA = new Int32Array(h); coreB = new Int32Array(h); coreRows = new Int32Array(h);
  }
  const first = firsts, last = lasts, ox = t.x * SS, oy = t.y * SS;
  const cx0 = t.cx0 - ox, cy0 = t.cy0 - oy, cx1 = t.cx1 - ox, cy1 = t.cy1 - oy;
  tx -= ox;
  ty -= oy;
  let Y0 = h, Y1 = 0;
  for (let i = 0; i < rects.length; i += 4) {
    const x0 = Math.max(rects[i]! + tx, cx0) | 0, y0 = Math.max(rects[i + 1]! + ty, cy0) | 0;
    const x1 = Math.min(rects[i + 2]! + tx, cx1) | 0, y1 = Math.min(rects[i + 3]! + ty, cy1) | 0;
    if (x0 >= x1 || y0 >= y1) continue;
    const r0 = y0 >> 2, r1 = (y1 - 1) >> 2, a = x0 >> 2, b = (x1 - 1) >> 2;
    // rows of px that no rectangle touched yet
    if (Y0 >= Y1) { Y0 = r0; Y1 = r0; }
    while (Y0 > r0) { Y0--; first[Y0] = w; last[Y0] = 0; coreRows[Y0] = 0; }
    while (Y1 <= r1) { first[Y1] = w; last[Y1] = 0; coreRows[Y1] = 0; Y1++; }
    const left = ACROSS[(x0 & 3) * 8 + (a === b ? ((x1 - 1) & 3) + 1 : SS)]!, right = ACROSS[((x1 - 1) & 3) + 1]!;
    for (let Y = r0; Y <= r1; Y++) {
      const down = DOWN[(Y === r0 ? y0 & 3 : 0) * 8 + (Y === r1 ? ((y1 - 1) & 3) + 1 : SS)]!, o = Y * w;
      if (a < first[Y]!) first[Y] = a;
      if (b >= last[Y]!) last[Y] = b + 1;
      bits[o + a]! |= left * down;
      if (a === b) continue;
      bits[o + b]! |= right * down;
      const m = 15 * down, rows = coreRows[Y]!;
      if (cores && b - a > CORE && rows !== WHOLE) {
        if (rows === 0) { coreA[Y] = a + 1; coreB[Y] = b; coreRows[Y] = down; continue; }
        // the core goes on where both have it, and the rest of the two gets marks
        const from = coreA[Y]!, to = coreB[Y]!, A = Math.max(from, a + 1), B = Math.min(to, b);
        if (B - A >= CORE) {
          orBits(bits, o + from, o + A, 15 * rows);
          orBits(bits, o + B, o + to, 15 * rows);
          orBits(bits, o + a + 1, o + A, m);
          orBits(bits, o + B, o + b, m);
          coreA[Y] = A; coreB[Y] = B; coreRows[Y] = rows | down;
          continue;
        }
      }
      orBits(bits, o + a + 1, o + b, m);
    }
  }
  // a core without all its sample rows is no core
  for (let Y = Y0; Y < Y1; Y++) {
    if (coreRows[Y] === WHOLE) continue;
    if (coreRows[Y] !== 0) orBits(bits, Y * w + coreA[Y]!, Y * w + coreB[Y]!, 15 * coreRows[Y]!);
    coreA[Y] = coreB[Y] = 0;
  }
  markY0 = Y0;
  markY1 = Y1;
}

/** A paint: the colour of each device px of the frame. */
export abstract class Paint {
  /** The colour of the px of the last `at`: premultiplied bytes. */
  readonly c = new Int32Array(4);
  /** Text only: the density of each channel of the px (saffron.ts), else null. */
  density: Int32Array | null = null;
  /** One colour for all px: `at` does nothing. */
  readonly solid: boolean = false;
  /** Sets `c` (and `density`) to the colour of device px (X, Y) of the frame. */
  abstract at(X: number, Y: number): void;
  /** The colours of the `n` device px from (X, Y) to the right, into `out` from index 0. */
  row(X: number, Y: number, n: number, out: Int32Array) {
    const c = this.c;
    for (let i = 0; i < n; i++) {
      this.at(X + i, Y);
      out[i] = pack(c[0]!, c[1]!, c[2]!, c[3]!);
    }
  }
}

/** Colours as 32-bit numbers over their bytes (`data`: RGBA bytes that start on a multiple of 4). */
const packed = (data: Uint8Array | Uint8ClampedArray) => new Int32Array(data.buffer, data.byteOffset, data.length >> 2);

/** The colours of a row of px (`Paint.row`). */
let line = new Int32Array(0);

/** A text px: colour `c` over `d` with the density `k` of each channel, as `textByte` of saffron.ts blends it. */
function textOver(c: Int32Array, k: Int32Array, d: number): number {
  let out = 0;
  for (let n = 0; n < 4; n++) {
    const v = (d >>> (n * 8)) & 255;
    out |= clamp(v + (((c[n]! - ((v * c[3]!) >> 8)) * k[n]!) >> 8), 0, 255) << (n * 8);
  }
  return out;
}

/** Paints the samples of the rectangles `rects` (moved by `tx`, `ty`) that the `level` open masks cover, as a cover of
 *  the GPU renderer: `s` over the sample in bytes (s + ((d * (256 - s.a)) >> 8)), or a text px as `textByte` of
 *  saffron.ts blends it with the density of each channel. */
export function cover(t: Samples, rects: Float32Array, tx: number, ty: number, level: number, p: Paint) {
  const { bits, w } = t, mask = level ? t.masks[level]! : null;
  mark(t, bits, rects, tx, ty, mask === null && p.density === null);
  let color = 0;
  if (p.solid) {
    p.at(0, 0);
    const c = p.c;
    color = pack(c[0]!, c[1]!, c[2]!, c[3]!);
  } else if (line.length < w) line = new Int32Array(w);
  for (let Y = markY0; Y < markY1; Y++) {
    const o = Y * w, e = o + lasts[Y]!, ca = o + coreA[Y]!, cb = o + coreB[Y]!;
    if (cb > ca) {
      if (p.solid) solidRun(t, ca, cb, color);
      else {
        p.row(t.x + ca - o, t.y + Y, cb - ca, line);
        colorRun(t, ca, cb, line);
      }
    }
    if (mask !== null) for (let q = o + firsts[Y]!; q < e; q++) bits[q]! &= mask[q]!;
    for (let q = o + firsts[Y]!; q < e;) {
      // the marks on the left of the core, then those on its right
      const left = cb > ca && q <= ca;
      q = nextMark(bits, q, left ? ca : e);
      if (left && q === ca) { q = cb; continue; }
      if (q === e) break;
      // a stretch of px that the paint covers, in whole or in part
      const a = q++;
      while (q < e && bits[q] !== 0) q++;
      if (p.solid) solidRow(t, a, q, color);
      else if (p.density !== null) textRow(t, a, q, t.x + a - o, t.y + Y, p);
      else {
        p.row(t.x + a - o, t.y + Y, q - a, line);
        colorRow(t, a, q, line);
      }
      bits.fill(0, a, q);
    }
  }
}

/** The first index from `q` on, before `b`, whose number is not 0 (a px with a block); `b` when there is none. */
function nextBlock(blocks: Int32Array, q: number, b: number): number {
  for (; q + 3 < b; q += 4) if ((blocks[q]! | blocks[q + 1]! | blocks[q + 2]! | blocks[q + 3]!) !== 0) break;
  while (q < b && blocks[q] === 0) q++;
  return q;
}

/** `nextBlock` for the marks of a row (another function: each sees one type of array, so it stays fast). */
function nextMark(bits: Uint16Array, q: number, b: number): number {
  for (; q + 3 < b; q += 4) if ((bits[q]! | bits[q + 1]! | bits[q + 2]! | bits[q + 3]!) !== 0) break;
  while (q < b && bits[q] === 0) q++;
  return q;
}

/** Colour `color` over the whole px a to b - 1 of `t`. */
function solidRun(t: Samples, a: number, b: number, color: number) {
  const { px, blocks } = t, keep = 256 - (color >>> 24);
  if (color === 0) return;
  if (keep === 1) {
    for (let q = nextBlock(blocks, a, b); q < b; q = nextBlock(blocks, q + 1, b)) t.flat(q, color);
    px.fill(color, a, b);
    return;
  }
  for (let q = a; ; q++) {
    for (; q < b && blocks[q] === 0; q++) px[q] = over(color, px[q]!, keep);
    if (q >= b) break;
    overBlock(t, q, color, keep);
  }
}

/** The colours `colors` (from index 0) over the whole px a to b - 1 of `t`. */
function colorRun(t: Samples, a: number, b: number, colors: Int32Array) {
  const { px, blocks } = t;
  for (let q = a; ; q++) {
    for (; q < b && blocks[q] === 0; q++) {
      const color = colors[q - a]!;
      px[q] = color >>> 24 === 255 ? color : over(color, px[q]!, 256 - (color >>> 24));
    }
    if (q >= b) break;
    const color = colors[q - a]!;
    if (color >>> 24 === 255) t.flat(q, color);
    else if (color !== 0) overBlock(t, q, color, 256 - (color >>> 24));
  }
}

/** Colour `color` over all samples of px `q`, which has a block. */
function overBlock(t: Samples, q: number, color: number, keep: number) {
  const pool = t.pool, s = t.blocks[q]! * N;
  for (let k = s; k < s + N; k++) pool[k] = over(color, pool[k]!, keep);
}

/** Colour `color` over the marked samples of the px a to b - 1 of `t`. */
function solidRow(t: Samples, a: number, b: number, color: number) {
  const { bits, px, blocks } = t, keep = 256 - (color >>> 24);
  if (color === 0) return;
  for (let q = a; q < b; q++) {
    let m = bits[q]!;
    if (m === ALL && keep === 1) {
      // a stretch of whole px under an opaque colour
      const from = q;
      for (; q < b && bits[q] === ALL; q++) if (blocks[q] !== 0) t.flat(q, color);
      if (q - from < 12) for (let k = from; k < q; k++) px[k] = color;
      else px.fill(color, from, q);
      q--;
      continue;
    }
    if (blocks[q] === 0) {
      const d = px[q]!, v = keep === 1 ? color : over(color, d, keep);
      if (m === ALL) { px[q] = v; continue; }
      if (v === d) continue;
      const s = t.split(q), pool = t.pool;
      for (; m; m &= m - 1) pool[s + 31 - Math.clz32(m & -m)] = v;
    } else {
      const s = blocks[q]! * N, pool = t.pool;
      if (keep === 1) for (; m; m &= m - 1) pool[s + 31 - Math.clz32(m & -m)] = color;
      else for (; m; m &= m - 1) { const j = s + 31 - Math.clz32(m & -m); pool[j] = over(color, pool[j]!, keep); }
    }
  }
}

/** The colours `colors` (from index 0) over the marked samples of the px a to b - 1 of `t`. */
function colorRow(t: Samples, a: number, b: number, colors: Int32Array) {
  const { bits, px, blocks } = t;
  for (let q = a; q < b; q++) {
    let m = bits[q]!;
    const color = colors[q - a]!, keep = 256 - (color >>> 24);
    if (color === 0) continue;
    if (blocks[q] === 0) {
      const d = px[q]!, v = keep === 1 ? color : over(color, d, keep);
      if (m === ALL) { px[q] = v; continue; }
      if (v === d) continue;
      const s = t.split(q), pool = t.pool;
      for (; m; m &= m - 1) pool[s + 31 - Math.clz32(m & -m)] = v;
    } else if (keep === 1 && m === ALL) t.flat(q, color);
    else {
      const s = blocks[q]! * N, pool = t.pool;
      for (; m; m &= m - 1) { const j = s + 31 - Math.clz32(m & -m); pool[j] = keep === 1 ? color : over(color, pool[j]!, keep); }
    }
  }
}

/** A text (`Paint.density`) over the marked samples of the px a to b - 1 of `t`: px `a` is px (X, Y) of the frame. */
function textRow(t: Samples, a: number, b: number, X: number, Y: number, p: Paint) {
  const { bits, px, blocks } = t, c = p.c, k = p.density!;
  for (let q = a; q < b; q++) {
    let m = bits[q]!;
    p.at(X + q - a, Y);
    if (m === ALL && blocks[q] === 0) { px[q] = textOver(c, k, px[q]!); continue; }
    const s = t.split(q), pool = t.pool;
    for (; m; m &= m - 1) { const j = s + 31 - Math.clz32(m & -m); pool[j] = textOver(c, k, pool[j]!); }
  }
}

/** Starts mask `n` (from 1) of `t`: it covers no sample yet. */
export function maskOpen(t: Samples, n: number) {
  const size = t.w * t.h;
  if ((t.masks[n]?.length ?? 0) < size) t.masks[n] = new Uint16Array(size);
  else t.masks[n]!.fill(0, 0, size);
}

/** Adds one of its fills to mask `n`: the fills of a mask add up as a union. */
export function maskAdd(t: Samples, rects: Float32Array, tx: number, ty: number, n: number) {
  mark(t, t.masks[n]!, rects, tx, ty, false);
}

/** Ends mask `n`: it covers only samples that the masks around it cover too. */
export function maskEnd(t: Samples, n: number) {
  if (n < 2) return;
  const m = t.masks[n]!, outer = t.masks[n - 1]!, size = t.w * t.h;
  for (let p = 0; p < size; p++) m[p]! &= outer[p]!;
}

/** Fills the samples whose centre is inside box x0..x1, y0..y1 (frame samples, not whole) with paint `p`, over them in
 *  bytes, with no mask: the stage colour. */
export function fillBox(t: Samples, x0: number, y0: number, x1: number, y1: number, p: Paint) {
  cover(t, Float32Array.of(Math.ceil(x0 - 0.5), Math.ceil(y0 - 0.5), Math.ceil(x1 - 0.5), Math.ceil(y1 - 0.5)), 0, 0, 0, p);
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
  override readonly solid = true;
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

  /** The kinds with spread pad in loops of their own (most gradients), the others px by px. */
  override row(X: number, Y: number, n: number, out: Int32Array) {
    const kind = this.kind;
    if (kind === 3 || this.spread !== 0) { super.row(X, Y, n, out); return; }
    const y = Y * SS, { ia, ib, itx, ity } = this, cy = this.ic * y, dy = this.id * y, ramp = packed(this.ramp);
    if (kind === 1) {
      for (let i = 0; i < n; i++) {
        const v = Math.floor((ia * ((X + i) * SS) + cy + itx + 1) * 128 + 0.001);
        out[i] = ramp[v < 0 ? 0 : v > 256 ? 256 : v]!;
      }
      return;
    }
    for (let i = 0; i < n; i++) {
      const x = (X + i) * SS, px = ia * x + cy + itx, py = ib * x + dy + ity, d = px * px + py * py;
      out[i] = ramp[d >= 1 ? 256 : Math.floor(256 * Math.sqrt(d < RADIAL_FLOOR ? RADIAL_FLOOR : d) + 0.5)]!;
    }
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
    this.transform(this.table(X, Y));
  }

  /** True when device px (X, Y) takes the table path of a colour transform (`cxf` 1). */
  private table(X: number, Y: number): boolean {
    const r = this.runs, j = Y * this.runsW + X;
    return r !== null && X >= 0 && X < this.runsW && j >= 0 && j < r.length && r[j] === 0;
  }

  /** The colour transform on `c`. */
  private transform(table: boolean) {
    const c = this.c;
    if (this.fade > 0) faded(c, this.fade);
    else if (this.cxf === 2) cxOpaque(c, this.cx);
    else if (this.cxf === 1) {
      if (table) cxTable(c, this.cx);
      else cxFloat(c, this.cx);
    }
  }

  /** The px with their texels inside the bitmap (or a fill that repeats or has no smoothing) mix whole colours; the
   *  others go px by px. */
  override row(X: number, Y: number, n: number, out: Int32Array) {
    if (this.mixing === 0 || !this.pm) { super.row(X, Y, n, out); return; }
    const { w, h, repeat, smoothing, steps: s, c } = this, tex = packed(this.data), across = this.mixing === 1;
    const du = s[0]!, dv = s[1]!;
    let u = (Math.imul(X, du) + Math.imul(Y, s[2]!) + this.start[0]!) | 0, v = (Math.imul(X, dv) + Math.imul(Y, s[3]!) + this.start[1]!) | 0;
    const plain = this.fade <= 0 && this.cxf === 0, runs = this.cxf === 1 && this.runs !== null;
    // the last colour and its transform
    let from = 0, to = 0, how = -1;
    for (let i = 0; i < n; i++, u = (u + du) | 0, v = (v + dv) | 0) {
      let x = u >> 16, y = v >> 16, t: number;
      if (repeat) { x %= w; if (x < 0) x += w; y %= h; if (y < 0) y += h; }
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        const k = y * w + x;
        t = tex[k]!;
        if (smoothing) {
          const b = tex[k + 1]!, d = tex[k + w]!, e = tex[k + w + 1]!;
          if (b !== t || d !== t || e !== t) {
            const fx = (u >> 8) & 255, fy = (v >> 8) & 255;
            t = across ? mix8(mix8(t, b, fx), mix8(d, e, fx), fy) : mix8(mix8(t, d, fy), mix8(b, e, fy), fx);
          }
        }
      } else {
        this.at(X + i, Y);
        out[i] = pack(c[0]!, c[1]!, c[2]!, c[3]!);
        continue;
      }
      if (!plain) {
        const table = runs && this.table(X + i, Y) ? 1 : 0;
        if (t !== from || table !== how) {
          from = t;
          how = table;
          c[0] = t & 255; c[1] = (t >>> 8) & 255; c[2] = (t >>> 16) & 255; c[3] = t >>> 24;
          this.transform(table === 1);
          to = pack(c[0]!, c[1]!, c[2]!, c[3]!);
        }
        t = to;
      }
      out[i] = t;
    }
  }
}

/** A mix of two colours in bytes: a + (((b - a) * f) >> 8) for each channel, two channels at a time. */
function mix8(a: number, b: number, f: number): number {
  const g = 256 - f;
  return (((Math.imul(a & 0xff00ff, g) + Math.imul(b & 0xff00ff, f)) >>> 8) & 0xff00ff)
    | ((Math.imul((a >>> 8) & 0xff00ff, g) + Math.imul((b >>> 8) & 0xff00ff, f)) & 0xff00ff00);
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

/** Colour `s` of a group onto `d` in bytes, as FRAG_COMP does it: `mode` is a code of `BLEND_MODE` (glsl.ts). */
function blendPx(mode: number, s: number, d: number): number {
  const sa = s >>> 24, da = d >>> 24;
  let out = 0;
  if (mode === ADD) {
    for (let n = 0; n < 32; n += 8) out |= Math.min(255, ((s >>> n) & 255) + ((d >>> n) & 255)) << n;
    return out;
  }
  if (mode === 0) {
    if (sa === 255) return s;
    const keep = 256 - sa;
    if ((s & 255) <= sa && ((s >>> 8) & 255) <= sa && ((s >>> 16) & 255) <= sa) return over(s, d, keep);
    // an inner glow can give a channel 1 over its alpha, so each sum has its limit
    for (let n = 0; n < 32; n += 8) out |= Math.min(255, ((s >>> n) & 255) + ((((d >>> n) & 255) * keep) >> 8)) << n;
    return out;
  }
  if (da === 255) {
    for (let n = 0; n < 24; n += 8) out |= flashBlend(mode, (d >>> n) & 255, (s >>> n) & 255, sa) << n;
    return out | (255 << 24);
  }
  const fa = sa / 255, ga = da / 255;
  for (let n = 0; n < 24; n += 8) {
    const sc = ((s >>> n) & 255) / 255, dc = ((d >>> n) & 255) / 255;
    const B = blendOf(mode, ga > 0 ? dc / ga : 0, fa > 0 ? sc / fa : 0);
    out |= Math.round(clamp(sc * (1 - ga) + dc * (1 - fa) + fa * ga * B, 0, 1) * 255) << n;
  }
  return out | (Math.round(clamp(fa + ga - fa * ga, 0, 1) * 255) << 24);
}

const S = new Int32Array(4);

/** Colour `v` of a group under its colour transform: `fade`, else the float path when `cx` is set. */
function transformed(v: number, fade: number, cx: CxBytes | null): number {
  if (fade <= 0 && cx === null) return v;
  S[0] = v & 255; S[1] = (v >>> 8) & 255; S[2] = (v >>> 16) & 255; S[3] = v >>> 24;
  if (fade > 0) faded(S, fade);
  else cxFloat(S, cx!);
  return pack(S[0]!, S[1]!, S[2]!, S[3]!);
}

/** Composites group buffer `src` onto `dst` inside box x0..x1, y0..y1 (frame samples) on the samples that the `level`
 *  open masks of `dst` cover: the colour transform of the group (`fade`, else the float path when `cx` is set), then
 *  blend mode `mode` (glsl.ts `BLEND_MODE`), in bytes as FRAG_COMP does it. */
export function composite(dst: Samples, src: Samples, x0: number, y0: number, x1: number, y1: number, level: number, mode: number, fade: number, cx: CxBytes | null) {
  x0 = Math.max(x0, dst.cx0, src.x * SS); y0 = Math.max(y0, dst.cy0, src.y * SS);
  x1 = Math.min(x1, dst.cx1, (src.x + src.w) * SS); y1 = Math.min(y1, dst.cy1, (src.y + src.h) * SS);
  if (x1 <= x0 || y1 <= y0) return;
  const mask = level ? dst.masks[level]! : null;
  // an empty sample of the group leaves the sample below (the rounding of overlay does not)
  const skips = mode !== OVERLAY;
  // the last colour and its transform: most px of a group have the colour of their neighbour
  let from = 0, to = transformed(0, fade, cx);
  const X0 = Math.floor(x0 / SS), X1 = Math.ceil(x1 / SS), Y0 = Math.floor(y0 / SS), Y1 = Math.ceil(y1 / SS);
  for (let Y = Y0; Y < Y1; Y++) {
    const down = DOWN[Math.max(y0 - Y * SS, 0) * 8 + Math.min(y1 - Y * SS, SS)]!;
    let q = (Y - src.y) * src.w + X0 - src.x, p = (Y - dst.y) * dst.w + X0 - dst.x;
    for (let X = X0; X < X1; X++, q++, p++) {
      const sb = src.blocks[q]!, v = src.px[q]!;
      if (sb === 0 && v === 0 && skips) continue;
      let m = down * (X === X0 || X === X1 - 1 ? ACROSS[Math.max(x0 - X * SS, 0) * 8 + Math.min(x1 - X * SS, SS)]! : 15);
      if (mask !== null) m &= mask[p]!;
      if (m === 0) continue;
      if (sb === 0) {
        if (v !== from) { from = v; to = transformed(v, fade, cx); }
        if (to === 0 && skips) continue;
        if (m === ALL && (dst.blocks[p] === 0 || (mode === 0 && to >>> 24 === 255))) {
          dst.flat(p, mode === 0 && to >>> 24 === 255 ? to : blendPx(mode, to, dst.px[p]!));
          continue;
        }
        const o = dst.split(p), pool = dst.pool;
        for (; m; m &= m - 1) { const j = o + 31 - Math.clz32(m & -m); pool[j] = blendPx(mode, to, pool[j]!); }
        continue;
      }
      const o = dst.split(p), pool = dst.pool, sp = src.pool, so = sb * N;
      for (; m; m &= m - 1) {
        const j = 31 - Math.clz32(m & -m), u = sp[so + j]!;
        if (u !== from) { from = u; to = transformed(u, fade, cx); }
        if (to === 0 && skips) continue;
        pool[o + j] = blendPx(mode, to, pool[o + j]!);
      }
    }
  }
}

/** Colour `v` under a Flash colour matrix (4 x 5, offsets in bytes), in floats on straight colour, as the GPU renderer
 *  runs it (MATRIX_FRAG). */
function matrixPx(v: number, m: readonly number[]): number {
  const a = (v >>> 24) / 255, k = a > 0 ? 1 / (255 * a) : 0;
  const r = (v & 255) * k, g = ((v >>> 8) & 255) * k, b = ((v >>> 16) & 255) * k;
  const oa = clamp(m[15]! * r + m[16]! * g + m[17]! * b + m[18]! * a + m[19]! / 255, 0, 1);
  let out = Math.round(oa * 255) << 24;
  for (let c = 0; c < 3; c++) out |= Math.round(clamp(m[c * 5]! * r + m[c * 5 + 1]! * g + m[c * 5 + 2]! * b + m[c * 5 + 3]! * a + m[c * 5 + 4]! / 255, 0, 1) * oa * 255) << (c * 8);
  return out;
}

/** The colour matrix `m` on every sample of `g`. */
function colorMatrix(g: Samples, m: readonly number[]) {
  const { px, blocks, pool } = g, n = g.w * g.h;
  let from = 0, to = matrixPx(0, m);
  for (let p = 0; p < n; p++) {
    const b = blocks[p]!;
    if (b === 0) {
      if (px[p] !== from) { from = px[p]!; to = matrixPx(from, m); }
      px[p] = to;
    } else for (let k = b * N; k < b * N + N; k++) {
      if (pool[k] !== from) { from = pool[k]!; to = matrixPx(from, m); }
      pool[k] = to;
    }
  }
}

/** Runs filter list `list` on group buffer `g` (the whole box), at `s` device px a stage px, as the GPU renderer
 *  runs it (gpufilter.ts): a blur, a glow or a drop shadow works on the bitmap of the group (whole px, the mean of the
 *  samples in bytes, filter.ts), a colour matrix on what is there (samples or px). The result is in every sample of
 *  its px. Adds the kinds that it does not run to `failed`. */
export function groupFilters(g: Samples, list: Filter[], s: number, failed: Set<string>) {
  const n = g.w * g.h;
  /** The bitmap of the group as 4 planes, when it is not in `g`. */
  let planes: Uint8Array[] | null = null;
  const bitmap = (): Uint8Array[] => {
    if (planes) return planes;
    const p = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)];
    const [r, gr, b, a] = p as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    for (let i = 0; i < n; i++) {
      const v = g.mean(i);
      if (v) { r[i] = v; gr[i] = v >>> 8; b[i] = v >>> 16; a[i] = v >>> 24; }
    }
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
        if (planes) { g.spread(planes); planes = null; }
        colorMatrix(g, f.matrix);
        break;
      default:
        failed.add(f.type);
    }
  }
  if (planes) g.spread(planes);
}

// ------------------------------------------------------------ 3D pictures

/** Maps the flat picture of a perspective object into `dst` inside box x0..x1, y0..y1 (frame samples), as Flash
 *  Player maps the bitmap of a 3D object (WARP_FRAG of glsl.ts): `pic` holds the picture px (premultiplied colours, the
 *  mean of their samples), `pw` x `ph`. `inv` (row-major 3 x 3) maps frame samples to picture px, projective. A device
 *  px takes the place of its top left corner, where the corners of the picture are the centres of its corner px, and
 *  mixes 4 picture px down first with weights of 8 bits. Only the samples inside the picture take the colour. */
export function warp(dst: Samples, pic: Int32Array, pw: number, ph: number, inv: readonly number[], x0: number, y0: number, x1: number, y1: number) {
  x0 = Math.max(x0, dst.cx0); y0 = Math.max(y0, dst.cy0); x1 = Math.min(x1, dst.cx1); y1 = Math.min(y1, dst.cy1);
  if (x1 <= x0 || y1 <= y0) return;
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = inv as [number, number, number, number, number, number, number, number, number];
  const texel = (x: number, y: number) => (x < 0 || y < 0 || x >= pw || y >= ph ? 0 : pic[y * pw + x]!);
  /** True when the centre of sample (sx, sy) is in the picture, `edge` px or more inside it. */
  const inside = (sx: number, sy: number, edge: number) => {
    const px = sx + 0.5, py = sy + 0.5, w = h6 * px + h7 * py + h8;
    if (!(w > 0)) return false;
    const u = (h0 * px + h1 * py + h2) / w, v = (h3 * px + h4 * py + h5) / w;
    return u >= edge && v >= edge && u < pw - edge && v < ph - edge;
  };
  /** True when all samples of px (X, Y) are in the picture. */
  const whole = (X: number, Y: number) => {
    const a = X * SS, b = Y * SS, e = SS - 1;
    return a >= x0 && b >= y0 && a + SS <= x1 && b + SS <= y1 && inside(a, b, 1e-6) && inside(a + e, b, 1e-6) && inside(a, b + e, 1e-6) && inside(a + e, b + e, 1e-6);
  };
  const X0 = Math.floor(x0 / SS), X1 = Math.ceil(x1 / SS);
  for (let Y = Math.floor(y0 / SS); Y * SS < y1; Y++) {
    // the first and the last px of the row that are whole in the picture: it is a convex shape in the frame, so the px
    // between them are too
    let A = X0, B = X1;
    while (A < B && !whole(A, Y)) A++;
    while (B > A && !whole(B - 1, Y)) B--;
    for (let X = X0; X < X1; X++) {
      const cx = X * SS, cy = Y * SS;
      let m = ALL;
      if (X < A || X >= B) {
        m = DOWN[Math.max(y0 - cy, 0) * 8 + Math.min(y1 - cy, SS)]! * ACROSS[Math.max(x0 - cx, 0) * 8 + Math.min(x1 - cx, SS)]!;
        for (let k = 0; k < N; k++) if (!inside(cx + (k % SS), cy + Math.floor(k / SS), 0)) m &= ~(1 << k);
        if (m === 0) continue;
      }
      const qz = h6 * cx + h7 * cy + h8;
      const tx = clamp((((h0 * cx + h1 * cy + h2) / qz) * (pw - 1)) / pw, 0, pw - 1), ty = clamp((((h3 * cx + h4 * cy + h5) / qz) * (ph - 1)) / ph, 0, ph - 1);
      const u = Math.floor(tx * 65536), v = Math.floor(ty * 65536), ix = u >> 16, iy = v >> 16, fx = (u >> 8) & 255, fy = (v >> 8) & 255;
      const t00 = texel(ix, iy), t10 = texel(ix + 1, iy), t01 = texel(ix, iy + 1), t11 = texel(ix + 1, iy + 1);
      let c = t00;
      if (t10 !== t00 || t01 !== t00 || t11 !== t00) c = mix8(mix8(t00, t01, fy), mix8(t10, t11, fy), fx);
      const p = (Y - dst.y) * dst.w + X - dst.x;
      if (m === ALL) { dst.flat(p, c); continue; }
      const o = dst.split(p), pool = dst.pool;
      for (; m; m &= m - 1) pool[o + 31 - Math.clz32(m & -m)] = c;
    }
  }
}
