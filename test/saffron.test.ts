import { expect, test } from 'bun:test';
import type { Matrix, StaticText } from '../src/format/doc';
import { saffronDraws } from '../src/saffron';

const text = (matrix: Matrix): StaticText => ({ kind: 'text', id: 1, bounds: { xmin: 0, ymin: 0, xmax: 100, ymax: 100 }, matrix, runs: [] });
const at = (a: number, b: number, c: number, d: number): Matrix => ({ a, b, c, d, tx: 0, ty: 0 });

test('a text under a scale and a rotation draws with Saffron, a skewed or mirrored one draws its outlines', () => {
  const r = Math.PI / 6;
  expect(saffronDraws(text(at(1, 0, 0, 1)), at(0.05, 0, 0, 0.05))).toBe(true);
  expect(saffronDraws(text(at(2, 0, 0, 0.5)), at(0.05 * Math.cos(r), 0.05 * Math.sin(r), -0.05 * Math.sin(r), 0.05 * Math.cos(r)))).toBe(true);
  // iosys_d1_udongein tick 2160: a = d = 1.1375, c = -2.275 (px per twip times 20)
  expect(saffronDraws(text(at(1, 0, 0, 1)), at(1.1375 / 20, 0, -2.275 / 20, 1.1375 / 20))).toBe(false);
  expect(saffronDraws(text(at(1, 0, 0, -1)), at(0.05, 0, 0, 0.05))).toBe(false);
  // within 1/256 of the smaller scale: Saffron
  expect(saffronDraws(text(at(1, 0, 0.0001, 1)), at(0.05, 0, 0, 0.05))).toBe(true);
});
