// The gradients of Flash Player. The expected numbers are px of a Flash Player frame (`pve swf oracle` of the test
// chart tools/charts/gcharts.ts: boxes of 256 px with one gradient each, on black).
import { expect, test } from 'bun:test';
import type { Rgba } from '../src/format/doc';
import { gradientIndex, gradientMatrix, gradientRamp, solidColor, type RampStop } from '../src/gradient';

const stops = (...s: [number, ...Rgba][]): RampStop[] => s.map(([ratio, ...color]) => ({ ratio, color }));
const BW = stops([0, 0, 0, 0, 255], [255, 255, 255, 255, 255]);
/** The red bytes of ramp indexes `from`..`from + n - 1`. */
const reds = (ramp: Uint8Array, from: number, n: number) => Array.from({ length: n }, (_, k) => ramp[(from + k) * 4]);

test('a stop of ratio r is ramp index r, and index 256 has the last colour', () => {
  const ramp = gradientRamp(BW, false, undefined);
  expect(reds(ramp, 0, 4)).toEqual([0, 1, 2, 3]);
  expect(reds(ramp, 253, 4)).toEqual([253, 254, 255, 255]);
});

test('the bytes between two stops are rounded down', () => {
  const ramp = gradientRamp(stops([0, 0, 0, 0, 255], [100, 10, 200, 30, 255], [255, 250, 20, 220, 255]), false, undefined);
  expect(reds(ramp, 8, 4)).toEqual([0, 0, 1, 1]);
  expect(reds(ramp, 120, 5)).toEqual([40, 42, 44, 45, 47]);
});

test('a ramp colour is premultiplied with (alpha + 1) / 256, rounded down', () => {
  const ramp = gradientRamp(stops([0, 200, 100, 50, 0], [255, 200, 100, 50, 255]), false, undefined);
  expect(reds(ramp, 0, 10)).toEqual([0, 1, 2, 3, 3, 4, 5, 6, 7, 7]);
  expect(reds(ramp, 255, 1)).toEqual([200]);
});

test('a linear RGB gradient mixes linear bytes', () => {
  expect(reds(gradientRamp(BW, true, undefined), 0, 10)).toEqual([0, 12, 21, 28, 33, 38, 42, 46, 49, 52]);
});

test('the colour transform changes the stops, not the ramp colours', () => {
  const half = { rm: 0.5, gm: 0.5, bm: 0.5, am: 1, ra: 0, ga: 0, ba: 0, aa: 0 };
  // as Flash Player does (the chart has no colour transform). Stops 0 and 127: index 128 is
  // 128 * 127 / 255 rounded down.
  expect(reds(gradientRamp(BW, false, half), 127, 3)).toEqual([63, 63, 64]);
});

test('a linear gradient rounds the index down: a gradient of 128 px gives 0, 2, 4', () => {
  const at = (px: number) => gradientIndex('linear', 'pad', 0, (px - 64) / 64, 0);
  expect([0, 1, 2, 127, 128, 200].map(at)).toEqual([0, 2, 4, 254, 256, 256]);
});

test('reflect and repeat use indexes 0..255', () => {
  // 4 indexes a px, the px 2 indexes left of the start of the gradient and the px after it
  const at = (spread: 'reflect' | 'repeat', v: number) => gradientIndex('linear', spread, 0, v / 128 - 1, 0);
  expect([-2, 2, 254, 258].map((v) => at('reflect', v))).toEqual([1, 2, 254, 253]);
  expect([-2, 2, 254, 258].map((v) => at('repeat', v))).toEqual([254, 2, 254, 2]);
});

test('a plain radial gradient rounds to the nearest index and has a flat centre of index 8', () => {
  // radius 128 px: the px 100 px left of and 16 px above the centre is index 203 (202.5 rounded down is 202)
  expect(gradientIndex('radial', 'pad', 0, -100 / 128, -16 / 128)).toBe(203);
  expect([0, 1, 2, 3, 4, 5, 6].map((px) => gradientIndex('radial', 'pad', 0, px / 128, 0))).toEqual([8, 8, 8, 8, 8, 10, 12]);
  expect(gradientIndex('radial', 'pad', 0, 2, 0)).toBe(256);
});

test('a radial gradient with reflect or repeat has no flat centre', () => {
  expect(gradientIndex('radial', 'repeat', 0, 1 / 128, 0)).toBe(2);
  expect(gradientIndex('radial', 'reflect', 0, 129 / 128, 0)).toBe(253);
});

test('reflect and repeat take 255/256 of the translation of the gradient matrix', () => {
  const m = { a: 0.04, b: 0, c: 0, d: 0.04, tx: 2960, ty: 512 };
  expect(gradientMatrix(m, 'pad')).toEqual(m);
  expect(gradientMatrix(m, 'repeat')).toEqual({ ...m, tx: 2948.4375, ty: 510 });
});

test('a solid colour with alpha: the colour transform rounds down, then byte * (alpha + 1) >> 8', () => {
  // px of the chart tools/charts/lcharts.ts on black
  const fade = (n: number) => ({ rm: 1, gm: 1, bm: 1, am: n / 256, ra: 0, ga: 0, ba: 0, aa: 0 });
  expect(solidColor([200, 100, 50, 255], undefined)).toEqual([200, 100, 50, 255]);
  expect(solidColor([200, 100, 50, 255], fade(253))).toEqual([197, 98, 49, 252]);
  expect(solidColor([250, 251, 252, 255], fade(200))).toEqual([195, 196, 196, 199]);
  expect(solidColor([200, 100, 50, 128], undefined)).toEqual([100, 50, 25, 128]);
  expect(solidColor([200, 100, 50, 128], fade(253))).toEqual([99, 49, 24, 126]);
  expect(solidColor([1, 2, 3, 255], fade(65))).toEqual([0, 0, 0, 64]);
  expect(solidColor([255, 255, 255, 255], fade(0))).toEqual([0, 0, 0, 0]);
});
