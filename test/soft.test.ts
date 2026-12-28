// The raster of the Canvas2D renderer (src/soft.ts) against its rules sample by sample. The raster holds one colour for a
// px whose samples are all equal and works on whole px; the model here holds every sample and every mask count, and
// blends them one by one.
import { expect, test } from 'bun:test';
import { BLEND_MODE } from '../src/glsl';
import { BitmapPaint, composite, cover, CxBytes, cxFloat, faded, GradientPaint, groupFilters, maskAdd, maskEnd, maskOpen, Paint, Samples, SolidPaint, warp } from '../src/soft';

const SS = 4, W = 13, H = 9;
/** The box of the buffers: it does not start at px 0 of the frame. */
const X = -2, Y = 3;

/** Random numbers that are the same on each run. */
function random(seed: number): (n: number) => number {
  let s = seed;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 4294967296) * n);
  };
}

type Rgba = [number, number, number, number];
/** Every sample of a buffer: 4 bytes and a mask count. */
interface Model { data: Uint8ClampedArray; masks: Uint8Array; clip: [number, number, number, number] }
const model = (): Model => ({ data: new Uint8ClampedArray(W * H * SS * SS * 4), masks: new Uint8Array(W * H * SS * SS), clip: [X * SS, Y * SS, (X + W) * SS, (Y + H) * SS] });
const at = (sx: number, sy: number) => (sy - Y * SS) * W * SS + sx - X * SS;

/** Calls `fn` for each sample of the rectangles inside the clip. */
function each(m: Model, rects: Float32Array, tx: number, ty: number, fn: (j: number, sx: number, sy: number) => void) {
  for (let i = 0; i < rects.length; i += 4) {
    for (let y = Math.max(rects[i + 1]! + ty, m.clip[1]); y < Math.min(rects[i + 3]! + ty, m.clip[3]); y++) {
      for (let x = Math.max(rects[i]! + tx, m.clip[0]); x < Math.min(rects[i + 2]! + tx, m.clip[2]); x++) fn(at(x, y), x, y);
    }
  }
}

/** The bytes of sample `j` of `t`. */
function sample(t: Samples, j: number): Rgba {
  const sx = j % (W * SS), sy = Math.floor(j / (W * SS));
  const p = Math.floor(sy / SS) * W + Math.floor(sx / SS), b = t.blocks[p]!;
  const v = b ? t.pool[b * 16 + (sy % SS) * SS + (sx % SS)]! : t.px[p]!;
  return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];
}

function same(t: Samples, m: Model) {
  const got: Uint8ClampedArray = new Uint8ClampedArray(m.data.length);
  for (let j = 0; j < m.masks.length; j++) got.set(sample(t, j), j * 4);
  expect(got).toEqual(m.data);
}

/** Rectangles that do not overlap: some rows of samples, and some boxes of whole px. */
function shape(rnd: (n: number) => number): Float32Array {
  const out: number[] = [];
  let y = Y * SS - 3;
  while (y < (Y + H) * SS + 3) {
    const h = 1 + rnd(rnd(3) ? 3 : 14), a = (X - 1) * SS + rnd(W * SS), b = a + 1 + rnd(W * SS), c = b + 1 + rnd(9);
    out.push(a, y, b, y + h);
    if (rnd(2)) out.push(c, y, c + 1 + rnd(12), y + h);
    y += h + (rnd(3) ? 0 : rnd(5));
  }
  return Float32Array.from(out);
}

/** A premultiplied colour, often opaque or empty. */
function colour(rnd: (n: number) => number): Rgba {
  const a = [255, 255, 0, 1 + rnd(254), 1 + rnd(254)][rnd(5)]!;
  return [rnd(a + 1), rnd(a + 1), rnd(a + 1), a];
}

/** A paint with a colour of its own in each px, with or without the densities of a text. */
class Speckle extends Paint {
  override density: Int32Array | null;
  constructor(readonly seed: number, text: boolean) {
    super();
    this.density = text ? new Int32Array(4) : null;
  }
  at(x: number, y: number) {
    const rnd = random(this.seed + x * 7919 + y * 104729);
    this.c.set(colour(rnd));
    if (this.density) for (let n = 0; n < 4; n++) this.density[n] = rnd(3) ? rnd(256) : 0;
  }
}

/** `cover` on the model. */
function paint(m: Model, rects: Float32Array, tx: number, ty: number, level: number, p: Paint) {
  const c = p.c, d = m.data;
  each(m, rects, tx, ty, (j, sx, sy) => {
    if (m.masks[j] !== level) return;
    p.at(Math.floor(sx / SS), Math.floor(sy / SS));
    const k = p.density;
    for (let o = j * 4, n = 0; n < 4; n++) {
      d[o + n] = k ? d[o + n]! + (((c[n]! - ((d[o + n]! * c[3]!) >> 8)) * k[n]!) >> 8) : c[n]! + ((d[o + n]! * (256 - c[3]!)) >> 8);
    }
  });
}

/** Paints some random layers under some masks on both. */
function layers(t: Samples, m: Model, rnd: (n: number) => number, count: number) {
  const solid = new SolidPaint();
  let level = 0;
  for (let i = 0; i < count; i++) {
    const what = rnd(8), rects = shape(rnd), tx = rnd(9) - 4, ty = rnd(9) - 4;
    if (what === 0 && level < 3) {
      maskOpen(t, level + 1);
      for (const r of [rects, shape(rnd)]) {
        maskAdd(t, r, tx, ty, level + 1);
        each(m, r, tx, ty, (j) => { if (m.masks[j] === level) m.masks[j] = level + 1; });
      }
      maskEnd(t, ++level);
    } else if (what === 1 && level > 0) {
      m.masks.forEach((v, j) => { if (v === level) m.masks[j] = level - 1; });
      level--;
    } else {
      const p = what < 5 ? solid.set(...colour(rnd)) : new Speckle(rnd(1e6), what === 7);
      cover(t, rects, tx, ty, level, p);
      paint(m, rects, tx, ty, level, p);
    }
  }
  return level;
}

function buffer(): Samples {
  const t = new Samples();
  t.reset(X, Y, W, H);
  return t;
}

test('fills, texts and masks give each sample its rule', () => {
  const rnd = random(1);
  for (let k = 0; k < 60; k++) {
    const t = buffer(), m = model();
    layers(t, m, rnd, 14);
    same(t, m);
    // a buffer used again starts empty
    t.reset(X, Y, W, H);
    const n = model();
    layers(t, n, rnd, 5);
    same(t, n);
  }
});

test('draws stay inside the clip, and a cleared box is empty', () => {
  const rnd = random(2);
  for (let k = 0; k < 30; k++) {
    const t = buffer(), m = model();
    layers(t, m, rnd, 4);
    m.masks.fill(0);
    const x0 = (X + rnd(6)) * SS, y0 = (Y + rnd(4)) * SS, x1 = x0 + (1 + rnd(8)) * SS, y1 = y0 + (1 + rnd(6)) * SS;
    t.clear(x0, y0, x1, y1);
    each(m, Float32Array.of(x0, y0, x1, y1), 0, 0, (j) => m.data.fill(0, j * 4, j * 4 + 4));
    same(t, m);
    t.clip(x0, y0, x1, y1);
    m.clip = [Math.max(x0, m.clip[0]), Math.max(y0, m.clip[1]), Math.min(x1, m.clip[2]), Math.min(y1, m.clip[3])];
    layers(t, m, rnd, 4);
    same(t, m);
  }
});

test('the px of a buffer are the means of their samples, rounded down', () => {
  const rnd = random(3), t = buffer(), m = model();
  layers(t, m, rnd, 12);
  const out = new Uint8ClampedArray(W * H * 4);
  t.straight(out);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sum = [0, 0, 0, 0];
    for (let k = 0; k < 16; k++) for (let n = 0; n < 4; n++) sum[n]! += m.data[(((y * SS + (k >> 2)) * W * SS) + x * SS + (k & 3)) * 4 + n]!;
    const [r, g, b, a] = sum.map((v) => Math.floor(v / 16)) as Rgba;
    const mean = t.mean(y * W + x);
    expect([mean & 255, (mean >>> 8) & 255, (mean >>> 16) & 255, mean >>> 24]).toEqual([r, g, b, a]);
    expect([...out.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)]).toEqual([r, g, b].map((v) => (a ? Math.min(255, Math.round((v * 255) / a)) : 0)).concat(a));
  }
});

test('straight px go into a buffer premultiplied', () => {
  const rnd = random(4), rgba = Uint8ClampedArray.from({ length: W * H * 4 }, (_, i) => (i % 4 === 3 ? [0, 255, rnd(256)][rnd(3)]! : rnd(256)));
  const t = buffer();
  t.load(rgba);
  for (let p = 0; p < W * H; p++) {
    const a = rgba[p * 4 + 3]!, j = Math.floor(p / W) * SS * W * SS + (p % W) * SS;
    expect(sample(t, j)).toEqual([0, 1, 2].map((n) => Math.round((rgba[p * 4 + n]! * a) / 255)).concat(a) as Rgba);
  }
});

/** `flashBlend` and `blendOf` of soft.ts written as docs/RENDERING.md has them, for a group sample `s` over `d`. */
function blended(mode: string, s: Rgba, d: Rgba): Rgba {
  const a = s[3], cut = (v: number, hi: number) => Math.min(hi, Math.max(0, v));
  if (mode === 'layer') return s.map((v, n) => Math.min(255, v + ((d[n]! * (256 - a)) >> 8))) as Rgba;
  if (mode === 'add') return s.map((v, n) => Math.min(255, v + d[n]!)) as Rgba;
  const three = (f: (p: number, q: number) => number) => [0, 1, 2].map((n) => f(s[n]!, d[n]!));
  if (d[3] === 255) {
    return [...three((p, q) => {
      // a * B(q, p / a) in bytes times 255
      const B: Record<string, number> = {
        multiply: q * p, screen: a * q + 255 * p - q * p, lighten: Math.max(a * q, 255 * p), darken: Math.min(a * q, 255 * p), difference: Math.abs(a * q - 255 * p),
        subtract: Math.max(q - p, 0) * 255 - (255 - a) * q, invert: a * (255 - q),
        overlay: 2 * q <= 255 ? 2 * q * p : 255 * a - 2 * (255 - q) * (a - p) - 1, hardlight: 2 * p <= a ? 2 * q * p : 255 * a - 2 * (255 - q) * (a - p) - 1,
      };
      return cut(Math.trunc(((255 - a) * q + B[mode]!) / 255), 255);
    }), 255] as Rgba;
  }
  const sa = a / 255, da = d[3] / 255;
  const hard = (x: number, y: number) => (y < 0.5 ? x * 2 * y : x + (2 * y - 1) - x * (2 * y - 1));
  return [...three((p, q) => {
    const sc = p / 255, dc = q / 255, b = da > 0 ? dc / da : 0, c = sa > 0 ? sc / sa : 0;
    const B: Record<string, number> = {
      multiply: b * c, screen: b + c - b * c, lighten: Math.max(b, c), darken: Math.min(b, c), difference: Math.abs(b - c), subtract: Math.max(b - c, 0), invert: 1 - b,
      overlay: hard(c, b), hardlight: hard(b, c),
    };
    return Math.round(cut(sc * (1 - da) + dc * (1 - sa) + sa * da * B[mode]!, 1) * 255);
  }), Math.round(cut(sa + da - sa * da, 1) * 255)] as Rgba;
}

test.each(Object.keys(BLEND_MODE).filter((m) => m !== 'normal' && m !== 'alpha' && m !== 'erase'))('a group composites in blend mode %s sample by sample', (mode) => {
  const rnd = random(5), code = BLEND_MODE[mode as keyof typeof BLEND_MODE]!;
  for (let k = 0; k < 24; k++) {
    const t = buffer(), m = model(), g = buffer(), h = model();
    if (k % 3) {
      const all = Float32Array.of(X * SS, Y * SS, (X + W) * SS, (Y + H) * SS), back = new SolidPaint().set(rnd(256), rnd(256), rnd(256), 255);
      cover(t, all, 0, 0, 0, back);
      paint(m, all, 0, 0, 0, back);
    }
    const level = layers(t, m, rnd, 8);
    layers(g, h, rnd, 5);
    const fade = k % 4 === 1 ? 1 + rnd(255) : 0;
    const cx = k % 4 === 2 ? new CxBytes().set({ rm: 0.6, gm: 1.2, bm: 1, am: 0.8, ra: 20, ga: -9, ba: 0, aa: 5 }) : null;
    const box: [number, number, number, number] = [X * SS + rnd(9), Y * SS + rnd(9), (X + W) * SS - rnd(9), (Y + H) * SS - rnd(9)];
    composite(t, g, ...box, level, code, fade, cx);
    each(m, Float32Array.from(box), 0, 0, (j) => {
      if (m.masks[j] !== level) return;
      const s = Int32Array.from(h.data.subarray(j * 4, j * 4 + 4));
      if (fade) faded(s, fade);
      else if (cx) cxFloat(s, cx);
      m.data.set(blended(mode, [...s] as Rgba, [...m.data.subarray(j * 4, j * 4 + 4)] as Rgba), j * 4);
    });
    same(t, m);
  }
});

test('a colour matrix works on each sample, and on the px after a blur', () => {
  const rnd = random(6), t = buffer(), m = model();
  layers(t, m, rnd, 9);
  const matrix = [0.3, 0.6, 0.1, 0, 10, 0.2, 0.5, 0.1, 0.1, 0, 0, 0, 1.4, 0, -20, 0, 0, 0, 0.9, 0];
  const blurred = buffer(), n = model();
  layers(blurred, n, random(6), 9);
  groupFilters(t, [{ type: 'colorMatrix', matrix }], 1, new Set());
  const run = (p: Rgba): Rgba => {
    const a = p[3] / 255, u = a > 0 ? 1 / (255 * a) : 0, v = [0, 1, 2].map((c) => p[c]! * u), cut = (x: number) => Math.min(1, Math.max(0, x));
    const row = (k: number) => cut(matrix[k]! * v[0]! + matrix[k + 1]! * v[1]! + matrix[k + 2]! * v[2]! + matrix[k + 3]! * a + matrix[k + 4]! / 255);
    return [Math.round(row(0) * row(15) * 255), Math.round(row(5) * row(15) * 255), Math.round(row(10) * row(15) * 255), Math.round(row(15) * 255)];
  };
  for (let j = 0; j < m.masks.length; j++) expect(sample(t, j)).toEqual(run([...m.data.subarray(j * 4, j * 4 + 4)] as Rgba));
  const only = buffer();
  layers(only, model(), random(6), 9);
  const blur = { type: 'blur', blurX: 5, blurY: 3, passes: 2 } as const;
  groupFilters(only, [blur], 1, new Set());
  groupFilters(blurred, [blur, { type: 'colorMatrix', matrix }], 1, new Set());
  for (let j = 0; j < m.masks.length; j++) expect(sample(blurred, j)).toEqual(run(sample(only, j)));
});

test('a 3D picture covers the samples whose centre is in it', () => {
  const rnd = random(7), pw = 7, ph = 6, pic = Int32Array.from({ length: pw * ph }, () => (rnd(256) | (rnd(256) << 8) | (rnd(256) << 16) | (255 << 24)));
  for (const inv of [[0.15, 0.03, 0.2, -0.04, 0.16, -1.5, 0, 0, 1], [0.2, 0.01, 0.1, 0.02, 0.17, -2, 0.004, -0.006, 1.1], [0.05, 0, 3, 0, 0.05, 1, 0, 0, 1], [-0.2, 0, 6, 0, 0.3, -4, 0.03, 0, 0.6]]) {
    const t = buffer(), [h0, h1, h2, h3, h4, h5, h6, h7, h8] = inv as [number, number, number, number, number, number, number, number, number];
    const x0 = X * SS + 1, y0 = Y * SS + 2, x1 = (X + W) * SS - 3, y1 = (Y + H) * SS - 1;
    warp(t, pic, pw, ph, inv, x0, y0, x1, y1);
    for (let sy = Y * SS; sy < (Y + H) * SS; sy++) for (let sx = X * SS; sx < (X + W) * SS; sx++) {
      const w = h6 * (sx + 0.5) + h7 * (sy + 0.5) + h8, u = (h0 * (sx + 0.5) + h1 * (sy + 0.5) + h2) / w, v = (h3 * (sx + 0.5) + h4 * (sy + 0.5) + h5) / w;
      const inside = sx >= x0 && sy >= y0 && sx < x1 && sy < y1 && w > 0 && u >= 0 && v >= 0 && u < pw && v < ph;
      expect(sample(t, at(sx, sy))[3]).toBe(inside ? 255 : 0);
    }
  }
});

/** `row` of a paint gives the colours of `at`. */
function rows(p: Paint, x: number, n: number) {
  const out = new Int32Array(n);
  for (const y of [-3, 0, 1, 8, 40]) {
    p.row(x, y, n, out);
    for (let i = 0; i < n; i++) {
      p.at(x + i, y);
      expect(out[i]).toBe(p.c[0]! | (p.c[1]! << 8) | (p.c[2]! << 16) | (p.c[3]! << 24));
    }
  }
}

test('a row of a gradient has the colours of its px', () => {
  const rnd = random(8), p = new GradientPaint();
  p.ramp = Uint8Array.from({ length: 257 * 4 }, () => rnd(256));
  for (const kind of [1, 2, 3]) for (const spread of [0, 1, 2]) for (let k = 0; k < 6; k++) {
    p.kind = kind;
    p.spread = spread;
    p.focal = kind === 3 ? (rnd(250) - 125) / 256 : 0;
    const s = () => (rnd(2001) - 1000) / 40000;
    p.ia = s(); p.ib = s(); p.ic = s(); p.id = s(); p.itx = s() * 40; p.ity = s() * 40;
    rows(p, -5, 60);
  }
});

test('a row of a bitmap fill has the colours of its px', () => {
  const rnd = random(9), p = new BitmapPaint();
  p.w = 11;
  p.h = 9;
  p.data = Uint8Array.from({ length: p.w * p.h * 4 });
  for (let i = 0; i < p.w * p.h; i++) p.data.set(colour(rnd), i * 4);
  p.runsW = 50;
  const runs = Uint8Array.from({ length: 50 * 30 }, () => (rnd(3) ? 255 : 0));
  const change = { rm: 0.6, gm: 1.2, bm: 1, am: 0.8, ra: 20, ga: -9, ba: 0, aa: 5 };
  for (const mixing of [0, 1, 2]) for (const smoothing of [false, true]) for (const repeat of [false, true]) for (const how of [0, 1, 2, 3, 4]) {
    p.mixing = mixing;
    p.smoothing = smoothing;
    p.repeat = repeat;
    p.edge = !repeat;
    p.rim = smoothing && !repeat ? rnd(4) : 0;
    p.fade = how === 1 ? 100 : 0;
    p.cxf = how === 2 ? 2 : how >= 3 ? 1 : 0;
    p.runs = how === 4 ? runs : null;
    p.cx.set(how >= 2 ? change : undefined);
    const s = () => rnd(1 << 18) - (1 << 17);
    p.steps.set([s(), s() >> 2, s() >> 2, s()]);
    p.start.set([s() * 3, s() * 3]);
    p.ia = 0.1; p.ib = 0.02; p.ic = -0.01; p.id = 0.09; p.itx = 1; p.ity = 1;
    rows(p, -4, 40);
  }
});

test('large shapes give each sample its rule: their whole px go in stretches', () => {
  const rnd = random(10), w = 90, h = 6, t = new Samples(), solid = new SolidPaint();
  t.reset(0, 0, w, h);
  const want = new Uint8ClampedArray(w * h * SS * SS * 4);
  for (let k = 0; k < 120; k++) {
    // one or two long spans in each row of samples, with ends that move
    const rects: number[] = [];
    let a = rnd(60), b = a + 60 + rnd(260);
    for (let y = rnd(4); y < h * SS; ) {
      const n = 1 + rnd(rnd(4) ? 2 : 9);
      rects.push(a, y, b, y + n);
      if (rnd(2) && b < 340) rects.push(b + 1 + rnd(8), y, 357, y + n);
      y += n;
      a = Math.max(0, a + rnd(9) - 4 + (rnd(9) ? 0 : 60));
      b = Math.min(350, Math.max(a + 1, b + rnd(9) - 4 - (rnd(9) ? 0 : 90)));
    }
    const p = rnd(3) ? solid.set(...colour(rnd)) : new Speckle(rnd(1e6), false), c = p.c, shape = Float32Array.from(rects);
    cover(t, shape, 0, 0, 0, p);
    for (let i = 0; i < shape.length; i += 4) for (let y = shape[i + 1]!; y < Math.min(shape[i + 3]!, h * SS); y++) for (let x = shape[i]!; x < shape[i + 2]!; x++) {
      p.at(x >> 2, y >> 2);
      for (let o = (y * w * SS + x) * 4, n = 0; n < 4; n++) want[o + n] = c[n]! + ((want[o + n]! * (256 - c[3]!)) >> 8);
    }
    if (k % 10 < 9) continue;
    const got = new Uint8ClampedArray(want.length);
    for (let y = 0; y < h * SS; y++) for (let x = 0; x < w * SS; x++) {
      const q = (y >> 2) * w + (x >> 2), v = t.blocks[q] ? t.pool[t.blocks[q]! * 16 + (y & 3) * 4 + (x & 3)]! : t.px[q]!, o = (y * w * SS + x) * 4;
      for (let n = 0; n < 4; n++) got[o + n] = (v >>> (n * 8)) & 255;
    }
    expect(got).toEqual(want);
  }
});
