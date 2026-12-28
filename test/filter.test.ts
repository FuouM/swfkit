// The filters of Flash movies (src/filter.ts). The expected numbers are px of Flash Player frames: `pve swf oracle` of
// a chart of bars and squares with blur, glow and drop shadow filters.
import { expect, test } from 'bun:test';
import type { Filter } from '../src/format/doc';
import { blurs, blurWidth, boxBlur, filterReach, mul255, runFilters, shadowAlpha, shadowPlanes, shadowTaps, strength88, strong, under } from '../src/filter';

/** A plane of `w` x `h` zeros with the px x0..x1, y0..y1 (the last ones not included) at 255. */
function plane(w: number, h: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const p = new Uint8Array(w * h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) p[y * w + x] = 255;
  return p;
}

/** The values of row `y` that are not 0. */
const row = (p: Uint8Array, w: number, y: number) => [...p.subarray(y * w, (y + 1) * w)].filter((v) => v > 0);

test('a box blur is centred on the px, and the px at its ends count in part', () => {
  const blur = (width: number, passes = 1) => row(boxBlur(plane(31, 3, 15, 0, 16, 3), 31, 3, width, 1, passes), 31, 1);
  expect(blur(1)).toEqual([255]);
  expect(blur(2)).toEqual([63, 127, 63]);
  expect(blur(3)).toEqual([85, 85, 85]);
  expect(blur(4)).toEqual([31, 63, 63, 63, 31]);
  expect(blur(2.5)).toEqual([76, 102, 76]);
  expect(blur(5.25)).toEqual([6, 48, 48, 48, 48, 48, 6]);
});

test('each pass of a blur rounds down', () => {
  const blur = (width: number, passes: number) => row(boxBlur(plane(31, 3, 15, 0, 16, 3), 31, 3, width, 1, passes), 31, 1);
  expect(blur(2, 2)).toEqual([15, 63, 95, 63, 15]);
  expect(blur(3, 3)).toEqual([9, 28, 56, 65, 56, 28, 9]);
});

test('a blur runs all its passes along x, then all its passes along y', () => {
  // a dot under a blur of 8 x 8 px, 2 passes: with x and y in turn, the px 1 left and 5 up of the dot is 0
  const b = boxBlur(plane(41, 41, 20, 20, 21, 21), 41, 41, 8, 8, 2);
  expect(b[15 * 41 + 19]).toBe(1);
  expect(b[20 * 41 + 20]).toBe(2);
});

test('a blur of 1 px is no blur, at any scale', () => {
  expect(blurWidth(1, 4)).toBe(1);
  expect(blurWidth(5, 2)).toBe(9);
  expect(blurs(1, 1)).toBe(false);
  expect(blurs(1, 2)).toBe(true);
  const p = plane(5, 5, 2, 2, 3, 3);
  expect(boxBlur(p, 5, 5, 1, 1, 3)).toBe(p);
});

test('a shadow moves the alpha by its offset in 1/256 px', () => {
  // a square of 6 px, a shadow 2 px away at 45 degrees (the angle as the movie stores it)
  const a = shadowAlpha(plane(16, 16, 4, 4, 10, 10), 16, 16, shadowTaps(0.7853851318359375, 2, 1));
  const at = (x: number, y: number) => a[y * 16 + x];
  expect([at(10, 5), at(11, 5), at(11, 6), at(10, 10)]).toEqual([148, 61, 106, 255]);
  expect([at(5, 10), at(5, 11), at(6, 11), at(11, 11)]).toEqual([148, 61, 106, 44]);
});

test('the weights of a shadow add up to 256, for both directions', () => {
  for (const [angle, d] of [[0, 0.037], [Math.PI, 1.48], [0.5236, 5], [3.927, 2], [0.7854, 2.5]] as const) {
    const t = shadowTaps(angle, d, 1);
    expect(t.near + t.left + t.up + t.far).toBe(256);
  }
  // 1.48 px to the left: the offset is - 2 px and 133 / 256
  expect(shadowTaps(Math.PI, 1.48, 1)).toMatchObject({ ix: -2, iy: 0, left: 133, near: 123 });
  expect(shadowTaps(0, 0, 1)).toEqual({ ix: 0, iy: 0, near: 256, left: 0, up: 0, far: 0 });
});

test('strength, colour and the object over the shadow', () => {
  expect(strong(11, strength88(10))).toBe(110);
  expect(strong(35, strength88(0.5))).toBe(17);
  expect(strong(200, strength88(10))).toBe(255);
  expect(mul255(255, 77)).toBe(77);
  expect(mul255(118, 144)).toBe(67);
  // a glow px of 118 under an object px of alpha 111
  expect(under(118, 111)).toBe(66);
  expect(under(72, 15)).toBe(67);
});

test('the reach of a filter list', () => {
  const glow: Filter = { type: 'glow', color: [255, 0, 0, 255], blurX: 5, blurY: 5, strength: 1, inner: false, knockout: false, passes: 1 };
  expect(filterReach([glow], 1)).toBe(4);
  expect(filterReach([glow, glow], 1)).toBe(8);
  expect(filterReach([{ ...glow, type: 'dropShadow', angle: 0, distance: 2.5, hideObject: false }], 1)).toBe(8);
  expect(filterReach([{ type: 'colorMatrix', matrix: [] }], 1)).toBe(0);
});

test('a glow around a square, on straight RGBA px', () => {
  // a blue square of 6 px in a bitmap of 16 px
  const w = 16, px = new Uint8ClampedArray(w * w * 4);
  for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) px.set([0, 0, 255, 255], (y * w + x) * 4);
  const at = (d: Uint8ClampedArray, x: number, y: number) => [...d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
  const glow = (strength: number, o: { inner?: boolean; knockout?: boolean } = {}) => {
    const d = px.slice();
    expect(runFilters(d, w, w, [{ type: 'glow', color: [255, 0, 0, 255], blurX: 4, blurY: 4, strength, inner: !!o.inner, knockout: !!o.knockout, passes: 1 }], 1)).toEqual([]);
    return d;
  };
  // Flash Player: 31 and 95 red left of the square at strength 1, the square as it was
  const one = glow(1);
  expect([at(one, 3, 8), at(one, 4, 8), at(one, 5, 8), at(one, 2, 8)]).toEqual([[255, 0, 0, 31], [255, 0, 0, 95], [0, 0, 255, 255], [0, 0, 0, 0]]);
  const ten = glow(10);
  expect([at(ten, 3, 8), at(ten, 4, 8)]).toEqual([[255, 0, 0, 255], [255, 0, 0, 255]]);
  expect(at(glow(10, { knockout: true }), 5, 8)).toEqual([0, 0, 0, 0]);
  // inner, strength 1: 95 red in the first px of the square, 31 in the second
  const inner = glow(1, { inner: true });
  expect([at(inner, 4, 8)[3], at(inner, 5, 8)[3], at(inner, 7, 8)]).toEqual([0, 255, [0, 0, 255, 255]]);
  expect([Math.round((at(inner, 5, 8)[0]! * 255) / 255), at(inner, 6, 8)[0]]).toEqual([95, 31]);
  expect(runFilters(px.slice(), w, w, [{ type: 'convolution', cols: 1, rows: 1, divisor: 1, bias: 0, matrix: [1], color: [0, 0, 0, 0], clamp: true, preserveAlpha: true }], 1)).toEqual(['convolution']);
});

/** One pass of a box blur as its rule says it: the sum over the box of each px. The oracle of the running sums. */
function slowPass(src: Uint8Array, w: number, h: number, box: number, down: boolean): Uint8Array {
  const out = new Uint8Array(src.length), r = (box - 1) / 2, full = Math.floor(r), part = r - full;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : src[y * w + x]!);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = (d: number) => (down ? at(x, y + d) : at(x + d, y));
    let s = 0;
    for (let d = -full; d <= full; d++) s += v(d);
    s += part * v(-full - 1);
    s += part * v(full + 1);
    out[y * w + x] = Math.floor(s / box + 1e-9);
  }
  return out;
}

/** Noise with empty and full parts, the same on each run. */
function noise(n: number, seed: number): Uint8Array {
  let s = seed;
  return Uint8Array.from({ length: n }, () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const v = (s >>> 16) & 1023;
    return v < 256 ? 0 : v > 767 ? 255 : v - 512 & 255;
  });
}

test('the running sums of a blur give the sum over the box of each px', () => {
  for (const [w, h] of [[23, 17], [1, 9], [9, 1], [40, 5]] as const) {
    for (const [wx, wy, passes] of [[2, 2, 1], [3, 1, 2], [1, 4.5, 3], [7.25, 5.6, 2], [60, 33.3, 1], [1.1, 1.1, 1]] as const) {
      let want = noise(w * h, w * 31 + h);
      const got = boxBlur(want.slice(), w, h, wx, wy, passes);
      for (let p = 0; p < passes && wx > 1; p++) want = slowPass(want, w, h, wx, false);
      for (let p = 0; p < passes && wy > 1; p++) want = slowPass(want, w, h, wy, true);
      expect(got).toEqual(want);
    }
  }
});

test('a shadow takes its four px, with 0 outside the plane', () => {
  const w = 13, h = 11, p = noise(w * h, 5);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : p[y * w + x]!);
  for (const [angle, d] of [[0.7, 3.3], [3.9, 4.1], [2.2, 0.4], [5.5, 30], [0, 13], [1.5708, 11]] as const) {
    const t = shadowTaps(angle, d, 1), got = shadowAlpha(p, w, h, t);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = x - t.ix, sy = y - t.iy;
      expect(got[y * w + x]).toBe((at(sx - 1, sy - 1) * t.far + at(sx, sy - 1) * t.up + at(sx - 1, sy) * t.left + at(sx, sy) * t.near) >> 8);
    }
  }
});

test('a glow or shadow gives each px its rule', () => {
  const n = 256;
  for (const inner of [false, true]) for (const knockout of [false, true]) for (const hideObject of [false, true]) {
    const f = { type: 'dropShadow', color: [200, 90, 255, 180], blurX: 1, blurY: 1, angle: 0, distance: 0, strength: 1.7, inner, knockout, hideObject, passes: 1 } satisfies Filter;
    const alpha = noise(n, 9), planes = [1, 2, 3].map((k) => noise(n, k).map((v, i) => Math.min(v, alpha[i]!))), got = [...planes.map((q) => q.slice()), alpha.slice()];
    shadowPlanes(got, 16, 16, f, 1);
    const col = [...f.color.slice(0, 3).map((v) => mul255(v, 180)), 180], alone = knockout || hideObject;
    for (let i = 0; i < n; i++) {
      const sa = alpha[i]!, a = strong(inner ? 255 - sa : sa, strength88(1.7)), ga = mul255(180, a);
      for (let c = 0; c < 4; c++) {
        const g = mul255(col[c]!, a), v = c < 3 ? planes[c]![i]! : sa;
        const o = inner ? (alone ? mul255(g, sa) : c === 3 ? sa : mul255(g, sa) + mul255(v, 255 - ga)) : knockout ? mul255(g, 255 - sa) : alone ? g : v + under(g, sa);
        expect(got[c]![i]).toBe(Math.min(255, o));
      }
    }
  }
});
