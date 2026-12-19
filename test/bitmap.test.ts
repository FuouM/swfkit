// Where a bitmap fill of Flash Player samples its bitmap. The rules are those of Flash Player. The Flash Player
// frame of the test chart tools/charts/bcharts.ts confirms each case here: the rows of the chart differ by under
// 1.1 levels from these rules.
import { expect, test } from 'bun:test';
import type { Matrix } from '../src/format/doc';
import { bitmapMix, bitmapPlace, halfBitmap, premultiply, smoothMix } from '../src/bitmap';

/** Device px to texels: `s` px a texel, turned by `deg`, the bitmap origin at (x, y) px. */
function inverse(s: number, deg: number, x: number, y: number): Matrix {
  const r = (deg * Math.PI) / 180, a = Math.cos(r) / s, b = -Math.sin(r) / s, c = Math.sin(r) / s, d = Math.cos(r) / s;
  return { a, b, c, d, tx: -(a * x + c * y), ty: -(b * x + d * y) };
}

test('a fill without rotation samples at the px centre: the matrix stays', () => {
  const inv = inverse(4, 0, 20.5, 8);
  const p = bitmapPlace(inv, 1, 16, 16, true);
  expect(p.level).toBe(0);
  expect(p.inv).toEqual(inv);
});

test('a mirrored fill and a fill turned 90 degrees sample at the px centre too', () => {
  const flip = bitmapPlace({ a: -0.5, b: 0, c: 0, d: 0.5, tx: 30, ty: -4 }, 1, 16, 16, true).inv;
  expect([flip.tx, flip.ty]).toEqual([30, -4]);
  const turn = bitmapPlace({ a: 0, b: -0.5, c: 0.5, d: 0, tx: 3, ty: 7 }, 1, 16, 16, true).inv;
  expect([turn.tx, turn.ty]).toEqual([3, 7]);
});

test('a fill turned 30 degrees samples 0.061 texels before the px centre (3 px a texel)', () => {
  const inv = inverse(3, 30, 20, 40), p = bitmapPlace(inv, 1, 16, 16, true).inv;
  expect(p.tx - inv.tx).toBeCloseTo(-0.061, 3);
  expect(p.ty - inv.ty).toBeCloseTo(-0.061, 3);
});

test('the steps are 16.16 numbers: 2.5 px a texel is 26214 / 65536 texels a px', () => {
  // the centre of px 2 is then just before texel 1, as Flash Player draws it (a float 0.4 puts it on texel 1)
  const p = bitmapPlace(inverse(2.5, 0, 0, 0), 1, 16, 16, true).inv;
  expect(p.a).toBe(26214 / 65536);
  expect(Math.floor(p.a * 2.5)).toBe(0);
});

test('over 2 texels a px the fill uses the half-size bitmap, while the size is even', () => {
  const at = (s: number, w: number, h: number) => bitmapPlace(inverse(s, 0, 0, 0), 1, w, h, true);
  expect(at(0.75, 16, 16).level).toBe(0);
  expect(at(0.5, 16, 16)).toMatchObject({ inv: { a: 1, b: -0, c: 0, d: 1, tx: 0, ty: 0 }, level: 1, w: 8, h: 8 });
  expect(at(0.3, 16, 16).level).toBe(1);
  expect(at(0.25, 16, 16).level).toBe(2);
  expect(at(0.1, 12, 16).level).toBe(2);
  expect(at(0.1, 15, 16).level).toBe(0);
});

test('`per` units a px: the GPU renderer gives samples (4 a px)', () => {
  const p = bitmapPlace({ a: 0.5, b: 0, c: 0, d: 0.5, tx: -6, ty: 0 }, 4, 16, 16, true);
  expect(p).toMatchObject({ inv: { a: 0.25, b: 0, c: 0, d: 0.25, tx: -3, ty: 0 }, level: 1, w: 8, h: 8 });
});

test('the half-size level halves the 16.16 start toward 0: an odd start lands just before a whole texel', () => {
  // 2 texels a px down: the start v of 3 / 65536 halves to 1 / 65536 (not 1.5). The smooth offset at 1 texel a px
  // is 0, so px row 0 samples v = 1 / 65536: texel 0 with weight 0. A start of -3 / 65536 halves to -1 / 65536:
  // texel -1 with weight 255 (Flash Player mixes 255 / 256 of the row before; the chart b2chart shows it).
  const v = (ty: number) => bitmapPlace({ a: 0.5, b: 0, c: 0, d: 0.5, tx: 0, ty: ty / 65536 }, 4, 64, 64, true).start[1];
  expect(v(3)).toBe(1);
  expect(v(-3)).toBe(-1);
  expect([v(-3) >> 16, (v(-3) >> 8) & 255]).toEqual([-1, 255]);
});

test('a half-size texel is the mean of 2 x 2 premultiplied texels, rounded down', () => {
  const src = premultiply(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 10, 20, 30, 255, 200, 100, 51, 128]));
  expect([...src.subarray(12)]).toEqual([100, 50, 26, 128]);
  expect([...halfBitmap(src, 2, 2)]).toEqual([91, 81, 77, 223]);
});

test('the smooth mix takes two texels at a time and rounds each step down', () => {
  // half way from 255 to 0 is 127: 255 + (-255 * 128 >> 8)
  expect(smoothMix('xy', 255, 0, 255, 0, 128, 0)).toBe(127);
  // the order changes the result: across first 52, down first 51
  expect(smoothMix('xy', 10, 200, 30, 90, 77, 200)).toBe(52);
  expect(smoothMix('yx', 10, 200, 30, 90, 77, 200)).toBe(51);
});

test('a fill without rotation that does not repeat mixes down first', () => {
  expect(bitmapMix({ a: 0.25, b: 0, c: 0, d: 0.25, tx: 0, ty: 0 }, false)).toBe('yx');
  expect(bitmapMix({ a: 0.25, b: 0, c: 0, d: 0.25, tx: 0, ty: 0 }, true)).toBe('xy');
  expect(bitmapMix({ a: 0.2, b: -0.1, c: 0.1, d: 0.2, tx: 0, ty: 0 }, false)).toBe('xy');
});
