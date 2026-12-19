// Where Flash Player draws the bitmap of an object with filters that moves. The expected places are px of Flash Player
// frames (`pve swf oracle` of the test chart tools/charts/ccharts.ts: a square with a glow that moves a part
// of a px each frame).
import { expect, test } from 'bun:test';
import type { Matrix } from '../src/format/doc';
import { cacheSnap } from '../src/geom';

const VIEW: Matrix = { a: 1 / 20, b: 0, c: 0, d: 1 / 20, tx: 0, ty: 0 };
/** The x of the object on frame `k` (canvas px), made at `start` twips and moved `step` twips a frame. */
const xs = (start: number, step: number, n: number) =>
  Array.from({ length: n }, (_, k) => cacheSnap({ a: 1, b: 0, c: 0, d: 1, tx: (start + step * k) / 20, ty: 0 }, step * k, 0, VIEW, 1).tx);

test('an object that moves 0.35 px a frame goes in steps of 1 px', () => {
  expect(xs(400, 7, 8)).toEqual([20, 20, 20, 21, 21, 21, 22, 22]);
});

test('the object keeps the part of a px that it had when its bitmap was made', () => {
  expect(xs(405, 7, 9)).toEqual([20.25, 20.25, 21.25, 21.25, 21.25, 22.25, 22.25, 22.25, 23.25]);
  expect(xs(1210, -7, 6)).toEqual([60.5, 60.5, 59.5, 59.5, 59.5, 58.5]);
});

test('a step of 3.3 px lands on the whole px below', () => {
  expect(xs(400, 66, 5)).toEqual([20, 23, 26, 30, 33]);
});

test('in samples (4 a px), as the GPU renderer calls it', () => {
  const view: Matrix = { a: 4 / 20, b: 0, c: 0, d: 4 / 20, tx: 0, ty: 0 };
  const at = (k: number) => cacheSnap({ a: 1, b: 0, c: 0, d: 1, tx: ((405 + 7 * k) * 4) / 20, ty: 0 }, 7 * k, 0, view, 4).tx;
  expect([0, 1, 2, 3].map(at)).toEqual([81, 81, 85, 85]);
});
