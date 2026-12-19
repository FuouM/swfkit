// The filters of Flash movies (src/filter.ts). The expected numbers are px of Flash Player frames: `pve swf oracle` of
// a chart of bars and squares with blur, glow and drop shadow filters.
import { expect, test } from 'bun:test';
import type { Filter } from '../src/format/doc';
import { blurs, blurWidth, boxBlur, filterReach, mul255, runFilters, shadowAlpha, shadowTaps, strength88, strong, under } from '../src/filter';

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
