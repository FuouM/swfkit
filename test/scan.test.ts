// The covered samples of a Flash fill (src/scan.ts): the column of an edge in a sample row as the plugin finds it.
import { expect, test } from 'bun:test';
import type { PathData } from '../src/format/doc';
import { scanFill } from '../src/scan';

/** The first covered column of sample row `row` (the fill lies right of its left edge). */
function leftAt(path: PathData, row: number): number | undefined {
  const t = scanFill(path, undefined, 0, 1, 0, 0, 1, true, 0).rects;
  for (let k = 0; k < t.length; k += 4) if (t[k + 1]! <= row && row < t[k + 3]!) return t[k];
  return undefined;
}

/** A fill between the straight edge (x0, y0)-(x1, y1) and column 4000, in samples. */
const wedge = (x0: number, y0: number, x1: number, y1: number): PathData => [0, x0, y0, 1, x1, y1, 1, 4000, y1, 1, 4000, y0, 1, x0, y0];

test('an edge exactly half a sample from a column rounds to the even column', () => {
  // row 134: x = 71 - 47 * 14 / 28 = 47.5, and 552 - 47 * 14 / 28 = 528.5
  expect(leftAt(wedge(71, 120, 24, 148), 134)).toBe(48);
  expect(leftAt(wedge(552, 120, 505, 148), 134)).toBe(528);
});

test('a straight edge longer than 256 samples is not cut in half', () => {
  // the line through (1845, -713) and (-1607, 2597) is at x 819.73 in row 270
  expect(leftAt(wedge(1845, -713, -1607, 2597), 270)).toBe(820);
});
