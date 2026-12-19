// The JPEG decoder of Flash Player (see "JPEG" in docs/RENDERING.md):
// - IJG libjpeg 9 with the slow integer IDCT (jidctint.c).
// - A chroma plane at half the size across or down is made full size by the scaled IDCT of libjpeg 9 (16 points from
//   the 8 of one block), not by an upsampling filter.
// - `scale` 2, 4 or 8 decodes at 1/scale with the reduced IDCTs of libjpeg 9 (4, 2 and 1 points from 8 for a full
//   plane, 8, 4 and 2 for a plane at half size): Flash Player decodes the half-size bitmaps of a JPEG so while the
//   full bitmap is not decoded (`scale_denom`).
// - YCbCr to RGB with factors of 16 bits, each product rounded down on its own.
// Baseline and extended sequential JPEG with Huffman codes only.
import { SwfError } from './reader.ts';

export interface JpegImage { width: number; height: number; rgba: Uint8Array }

const ZIGZAG = new Uint8Array([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]);

/** A Huffman table as libjpeg keeps it: per code length the largest code and where its values start. */
interface Huffman { maxcode: Int32Array; offset: Int32Array; values: Uint8Array }

interface Component {
  id: number; h: number; v: number; tq: number; dc: number; ac: number;
  /** IDCT points across and down: 8 / scale, twice that for a plane at half size. */
  nx: number; ny: number;
  /** Blocks across and down. */
  bw: number; bh: number;
  plane: Uint8Array; stride: number; pred: number;
}

// libjpeg's fixed factors: 13 bits, and FIX(x) for the factors of the 16-point IDCT
const fix = (x: number) => Math.floor(x * 8192 + 0.5);
const C16 = {
  a: fix(1.306562965), c: fix(0.275899379), d: fix(1.387039845), g: fix(0.601344887), h: fix(0.509795579),
  i: fix(1.353318001), j: fix(1.247225013), k: fix(1.093201867), l: fix(0.897167586), m: fix(0.666655658),
  n: fix(0.410524528), o: fix(2.286341144), p: fix(1.835730603), q: fix(0.138617169), r: fix(0.071888074),
  s: fix(1.125726048), t: fix(1.407403738), u: fix(0.766367282), v: fix(1.971951411), w: fix(1.065388962), x: fix(3.141271809),
};

/** The 8-point IDCT of jpeg_idct_islow on inputs `i` (step `st` from `at`). `e0`: input 0 shifted by 13 bits with
 *  the rounding of the pass. Writes the 8 sums before the final shift into `o`. */
function idct8(i: Int32Array, at: number, st: number, e0: number, o: Int32Array) {
  let z2 = i[at + 2 * st]!, z3 = i[at + 6 * st]!;
  let z1 = (z2 + z3) * 4433;
  let tmp2 = z1 + z2 * 6270, tmp3 = z1 - z3 * 15137;
  z3 = i[at + 4 * st]! << 13;
  let tmp0 = e0 + z3, tmp1 = e0 - z3;
  const t10 = tmp0 + tmp2, t13 = tmp0 - tmp2, t11 = tmp1 + tmp3, t12 = tmp1 - tmp3;
  tmp0 = i[at + 7 * st]!; tmp1 = i[at + 5 * st]!; tmp2 = i[at + 3 * st]!; tmp3 = i[at + st]!;
  z2 = tmp0 + tmp2; z3 = tmp1 + tmp3;
  z1 = (z2 + z3) * 9633;
  z2 = z2 * -16069 + z1; z3 = z3 * -3196 + z1;
  z1 = (tmp0 + tmp3) * -7373;
  tmp0 = tmp0 * 2446 + z1 + z2; tmp3 = tmp3 * 12299 + z1 + z3;
  z1 = (tmp1 + tmp2) * -20995;
  tmp1 = tmp1 * 16819 + z1 + z3; tmp2 = tmp2 * 25172 + z1 + z2;
  o[0] = t10 + tmp3; o[7] = t10 - tmp3; o[1] = t11 + tmp2; o[6] = t11 - tmp2;
  o[2] = t12 + tmp1; o[5] = t12 - tmp1; o[3] = t13 + tmp0; o[4] = t13 - tmp0;
}

/** The 4-point IDCT of jpeg_idct_4x4 (libjpeg 9) on inputs 0..3, as `idct8`. */
function idct4(i: Int32Array, at: number, st: number, e0: number, o: Int32Array) {
  const z2 = i[at + 2 * st]! << 13, t10 = e0 + z2, t12 = e0 - z2;
  const x1 = i[at + st]!, x3 = i[at + 3 * st]!, z1 = (x1 + x3) * 4433;
  const t0 = z1 + x1 * 6270, t2 = z1 - x3 * 15137;
  o[0] = t10 + t0; o[3] = t10 - t0; o[1] = t12 + t2; o[2] = t12 - t2;
}

/** The 2-point IDCT of jpeg_idct_2x2 (sum and difference of inputs 0 and 1), as `idct8`. */
function idct2(i: Int32Array, at: number, st: number, e0: number, o: Int32Array) {
  const z = i[at + st]! << 13;
  o[0] = e0 + z; o[1] = e0 - z;
}

/** The 1-point IDCT of jpeg_idct_1x1 (input 0), as `idct8`. */
function idct1(_i: Int32Array, _at: number, _st: number, e0: number, o: Int32Array) {
  o[0] = e0;
}

/** The 16-point IDCT of jpeg_idct_16x16 on 8 inputs, as `idct8`. */
function idct16(i: Int32Array, at: number, st: number, e0: number, o: Int32Array) {
  const K = C16;
  const i4 = i[at + 4 * st]!, i2 = i[at + 2 * st]!, i6 = i[at + 6 * st]!;
  let tmp1 = i4 * K.a, tmp2 = i4 * 4433;
  let tmp10 = e0 + tmp1, tmp11 = e0 - tmp1, tmp12 = e0 + tmp2, tmp13 = e0 - tmp2;
  let z3 = i2 - i6; const z4e = z3 * K.c; z3 *= K.d;
  let tmp0 = z3 + i6 * 20995; tmp1 = z4e + i2 * 7373; tmp2 = z3 - i2 * K.g; let tmp3 = z4e - i6 * K.h;
  const t20 = tmp10 + tmp0, t27 = tmp10 - tmp0, t21 = tmp12 + tmp1, t26 = tmp12 - tmp1;
  const t22 = tmp13 + tmp2, t25 = tmp13 - tmp2, t23 = tmp11 + tmp3, t24 = tmp11 - tmp3;
  const z1 = i[at + st]!; let z2 = i[at + 3 * st]!; z3 = i[at + 5 * st]!; const z4 = i[at + 7 * st]!;
  tmp11 = z1 + z3;
  tmp1 = (z1 + z2) * K.i; tmp2 = tmp11 * K.j; tmp3 = (z1 + z4) * K.k;
  tmp10 = (z1 - z4) * K.l; tmp11 *= K.m; tmp12 = (z1 - z2) * K.n;
  tmp0 = tmp1 + tmp2 + tmp3 - z1 * K.o;
  tmp13 = tmp10 + tmp11 + tmp12 - z1 * K.p;
  let w = (z2 + z3) * K.q;
  tmp1 += w + z2 * K.r; tmp2 += w - z3 * K.s;
  w = (z3 - z2) * K.t;
  tmp11 += w - z3 * K.u; tmp12 += w + z2 * K.v;
  z2 += z4;
  w = z2 * -K.m; tmp1 += w; tmp3 += w + z4 * K.w;
  w = z2 * -K.j; tmp10 += w + z4 * K.x; tmp12 += w;
  w = (z3 + z4) * -K.i; tmp2 += w; tmp3 += w;
  w = (z4 - z3) * K.n; tmp10 += w; tmp11 += w;
  o[0] = t20 + tmp0; o[15] = t20 - tmp0; o[1] = t21 + tmp1; o[14] = t21 - tmp1;
  o[2] = t22 + tmp2; o[13] = t22 - tmp2; o[3] = t23 + tmp3; o[12] = t23 - tmp3;
  o[4] = t24 + tmp10; o[11] = t24 - tmp10; o[5] = t25 + tmp11; o[10] = t25 - tmp11;
  o[6] = t26 + tmp12; o[9] = t26 - tmp12; o[7] = t27 + tmp13; o[8] = t27 - tmp13;
}

/** The 1-D IDCT kernel by the number of points it makes. */
const KERNELS: Record<number, typeof idct8> = { 1: idct1, 2: idct2, 4: idct4, 8: idct8, 16: idct16 };

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const coef = new Int32Array(64), work = new Int32Array(128), sums = new Int32Array(16);

/** Dequantizes block `coef` and writes its `nx` x `ny` samples at `o` of `out` (libjpeg 9's islow and its scaled
 *  kernels, 1 to 16 points each way). */
function idctBlock(q: Int32Array, nx: number, ny: number, out: Uint8Array, o: number, stride: number) {
  for (let k = 0; k < 64; k++) coef[k] = coef[k]! * q[k]!;
  // pass 1: the columns, scaled up by 2 bits
  const col = KERNELS[ny]!;
  for (let c = 0; c < 8; c++) {
    col(coef, c, 8, (coef[c]! << 13) + (1 << 10), sums);
    for (let r = 0; r < ny; r++) work[r * 8 + c] = sums[r]! >> 11;
  }
  // pass 2: the rows
  const row = KERNELS[nx]!;
  for (let r = 0; r < ny; r++) {
    row(work, r * 8, 1, (work[r * 8]! + 16) << 13, sums);
    const b = o + r * stride;
    for (let k = 0; k < nx; k++) out[b + k] = clamp((sums[k]! >> 18) + 128);
  }
}

function huffman(counts: Uint8Array, values: Uint8Array): Huffman {
  const maxcode = new Int32Array(18).fill(-1), offset = new Int32Array(17);
  let code = 0, k = 0;
  for (let l = 1; l <= 16; l++) {
    const n = counts[l - 1]!;
    offset[l] = k - code;
    if (n) { code += n; k += n; maxcode[l] = code - 1; }
    code <<= 1;
  }
  maxcode[17] = 0x7fffffff;
  return { maxcode, offset, values };
}

/** Decodes a JPEG file to straight RGBA (alpha 255) at 1/`scale` of its size (1, 2, 4 or 8, rounded up). `what` names
 *  it in errors. */
export function decodeJpeg(d: Uint8Array, what: string, scale = 1): JpegImage {
  const quant: Int32Array[] = [], dcs: Huffman[] = [], acs: Huffman[] = [];
  let comps: Component[] = [], width = 0, height = 0, restart = 0, p = 0, scanned = false;
  const u16 = (i: number) => (d[i]! << 8) | d[i + 1]!;
  const fail = (m: string): never => { throw new SwfError(`${what}: JPEG: ${m}`); };
  while (p + 1 < d.length) {
    if (d[p] !== 0xff) { p++; continue; }
    const m = d[p + 1]!;
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
    if (m === 0xff) { p++; continue; }
    if (m === 0xd9) { if (scanned) break; p += 2; continue; }
    const s = p + 4, e = p + 2 + u16(p + 2);
    if (e > d.length) fail('a marker segment runs past the end');
    if (m === 0xdb) {
      for (let i = s; i < e;) {
        const wide = d[i]! >> 4, t = new Int32Array(64), id = d[i]! & 15;
        i++;
        for (let k = 0; k < 64; k++) t[ZIGZAG[k]!] = wide ? u16(i + 2 * k) : d[i + k]!;
        i += wide ? 128 : 64;
        quant[id] = t;
      }
    } else if (m === 0xc4) {
      for (let i = s; i < e;) {
        const cls = d[i]! >> 4, id = d[i]! & 15, counts = d.subarray(i + 1, i + 17);
        let n = 0;
        for (const c of counts) n += c;
        (cls ? acs : dcs)[id] = huffman(counts, d.slice(i + 17, i + 17 + n));
        i += 17 + n;
      }
    } else if (m === 0xc0 || m === 0xc1) {
      if (d[s] !== 8) fail(`${d[s]} bits a sample`);
      height = u16(s + 1); width = u16(s + 3);
      const n = d[s + 5]!;
      if (n !== 1 && n !== 3) fail(`${n} components`);
      comps = [];
      for (let c = 0; c < n; c++) {
        const b = s + 6 + c * 3;
        comps.push({ id: d[b]!, h: d[b + 1]! >> 4, v: d[b + 1]! & 15, tq: d[b + 2]!, dc: 0, ac: 0, nx: 8, ny: 8, bw: 0, bh: 0, plane: new Uint8Array(0), stride: 0, pred: 0 });
      }
    } else if (m >= 0xc2 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) fail(`frame type SOF${m - 0xc0} is not decoded (baseline and extended sequential only)`);
    else if (m === 0xdd) restart = u16(s);
    else if (m === 0xda) {
      if (!comps.length) fail('a scan before the frame header');
      if (d[s] !== comps.length) fail('a scan of some components only (not interleaved)');
      for (let c = 0; c < d[s]!; c++) {
        const comp = comps.find((x) => x.id === d[s + 1 + c * 2]) ?? fail('a scan of an unknown component');
        comp.dc = d[s + 2 + c * 2]! >> 4; comp.ac = d[s + 2 + c * 2]! & 15;
      }
      p = scan(d, e, comps, quant, dcs, acs, width, height, restart, scale, fail);
      scanned = true;
      continue;
    }
    p = e;
  }
  if (!scanned) fail('no image data');
  const w = Math.ceil(width / scale), h = Math.ceil(height / scale);
  return { width: w, height: h, rgba: rgba(comps, w, h) };
}

function scan(d: Uint8Array, start: number, comps: Component[], quant: Int32Array[], dcs: Huffman[], acs: Huffman[], width: number, height: number, restart: number, scale: number, fail: (m: string) => never): number {
  const hmax = Math.max(...comps.map((c) => c.h)), vmax = Math.max(...comps.map((c) => c.v));
  const mcux = Math.ceil(width / (8 * hmax)), mcuy = Math.ceil(height / (8 * vmax));
  for (const c of comps) {
    const sx = hmax / c.h, sy = vmax / c.v;
    if ((sx !== 1 && sx !== 2) || (sy !== 1 && sy !== 2)) fail(`sampling ${c.h}x${c.v} of ${hmax}x${vmax}`);
    c.nx = (8 * sx) / scale; c.ny = (8 * sy) / scale;
    c.bw = mcux * c.h; c.bh = mcuy * c.v;
    c.stride = c.bw * c.nx;
    c.plane = new Uint8Array(c.stride * c.bh * c.ny);
    c.pred = 0;
    if (!quant[c.tq] || !dcs[c.dc] || !acs[c.ac]) fail('a table that the file does not define');
  }
  let p = start, bits = 0, nbits = 0;
  // one bit; a marker inside the data gives zeros, as libjpeg does
  const bit = (): number => {
    if (nbits === 0) {
      let b = 0;
      if (p < d.length) {
        b = d[p]!;
        if (b === 0xff) { if (d[p + 1] === 0) p += 2; else b = 0; } else p++;
      }
      bits = b; nbits = 8;
    }
    return (bits >> --nbits) & 1;
  };
  const receive = (n: number) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | bit(); return v < 1 << (n - 1) ? v - (1 << n) + 1 : v; };
  const decode = (h: Huffman) => {
    let code = bit(), l = 1;
    while (code > h.maxcode[l]!) { code = (code << 1) | bit(); l++; }
    if (l > 16) return 0;
    return h.values[code + h.offset[l]!] ?? 0;
  };
  let left = restart;
  for (let my = 0; my < mcuy; my++) for (let mx = 0; mx < mcux; mx++) {
    if (restart) {
      if (left === 0) {
        nbits = 0;
        while (p + 1 < d.length && !(d[p] === 0xff && d[p + 1]! >= 0xd0 && d[p + 1]! <= 0xd7)) p++;
        p += 2;
        for (const c of comps) c.pred = 0;
        left = restart;
      }
      left--;
    }
    for (const c of comps) {
      const q = quant[c.tq]!, dc = dcs[c.dc]!, ac = acs[c.ac]!;
      for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) {
        coef.fill(0);
        const t = decode(dc);
        c.pred += t ? receive(t) : 0;
        coef[0] = c.pred;
        for (let k = 1; k < 64;) {
          const rs = decode(ac), r = rs >> 4, s = rs & 15;
          if (!s) { if (r !== 15) break; k += 16; continue; }
          k += r;
          coef[ZIGZAG[Math.min(k, 63)]!] = receive(s);
          k++;
        }
        idctBlock(q, c.nx, c.ny, c.plane, (my * c.v + v) * c.ny * c.stride + (mx * c.h + h) * c.nx, c.stride);
      }
    }
  }
  return p;
}

function rgba(comps: Component[], width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const [Y, Cb, Cr] = comps as [Component, Component?, Component?];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4, l = Y.plane[y * Y.stride + x]!;
    if (!Cb || !Cr) { out[o] = out[o + 1] = out[o + 2] = l; out[o + 3] = 255; continue; }
    const cb = Cb.plane[y * Cb.stride + x]! - 128, cr = Cr.plane[y * Cr.stride + x]! - 128;
    out[o] = clamp(l + ((cr * 0x166e9) >> 16));
    out[o + 1] = clamp(l - ((cb * 0x581a) >> 16) - ((cr * 0xb6d2) >> 16));
    out[o + 2] = clamp(l + ((cb * 0x1c5a2) >> 16));
    out[o + 3] = 255;
  }
  return out;
}
