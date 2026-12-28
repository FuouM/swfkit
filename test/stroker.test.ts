// The stroker of Flash lines (src/stroker.ts): the pen width, where a line along the px grid goes, joins and caps.
import { expect, test } from 'bun:test';
import type { PathData } from '../src/format/doc';
import type { ScanFill } from '../src/scan';
import { penWidth, Stroker, type StrokeShape } from '../src/stroker';

const ID = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const style = (o: Partial<StrokeShape>): StrokeShape => ({ join: 'round', miter: 3, startCap: 'none', endCap: 'none', noClose: false, pixelHinting: false, ...o });

/** The samples that the line along `path` (samples) with a pen `t` samples wide covers. */
function tris(path: PathData, t: number, s: StrokeShape): ScanFill {
  const st = new Stroker(7);
  st.stroke(path, undefined, 0, ID, t, s, 'flash');
  return st.edges.fill(true);
}

/** The sample at point (x, y) is covered: the point is in a rectangle of `f` (x0, y0, x1, y1 each). */
function covers(f: ScanFill, x: number, y: number): boolean {
  const v = f.rects;
  for (let i = 0; i < v.length; i += 4) if (x >= v[i]! && x < v[i + 2]! && y >= v[i + 1]! && y < v[i + 3]!) return true;
  return false;
}

const xs = (f: ScanFill) => [f.box[0], f.box[2]];
/** Right along x to (100, 0), then down to (100, 100): a right angle with its outer corner at (110, -10). */
const corner: PathData = [0, 0, 0, 1, 100, 0, 1, 100, 100];
/** Out to (100, 0) and back at a sharp angle: the miter would reach about 20 half widths. */
const spike: PathData = [0, 0, 0, 1, 100, 0, 1, 0, 10];

test('a miter join fills the outer corner, a bevel join leaves it out', () => {
  expect(covers(tris(corner, 20, style({ join: 'miter', miter: 4 })), 108.5, -8.5)).toBe(true);
  expect(covers(tris(corner, 20, style({ join: 'bevel' })), 108.5, -8.5)).toBe(false);
});

test('a miter longer than its limit is cut off at the limit, not dropped', () => {
  // limit 4 on a pen of 20: the cut is 40 from the corner
  const cut = Math.max(...xs(tris(spike, 20, style({ join: 'miter', miter: 4 })))) - 100;
  expect(cut).toBeGreaterThan(38);
  expect(cut).toBeLessThan(42);
});

test('a square cap reaches half a width past the end, a "none" cap stops at it', () => {
  const far = (s: StrokeShape) => Math.max(...xs(tris([0, 0, 0, 1, 100, 0], 20, s)));
  expect(far(style({ endCap: 'square' }))).toBe(110);
  expect(far(style({ endCap: 'none' }))).toBe(100);
});

test('a round cap is an arc for a wide pen and flat for a pen of 1 px', () => {
  const far = (t: number) => Math.max(...xs(tris([0, 0, 0, 1, 100, 0], t, style({ endCap: 'round' })))) - 100;
  expect(far(20)).toBeGreaterThan(9);
  expect(far(20)).toBeLessThan(11);
  // the two ends of the arc are 4 samples apart: the stroker draws a line
  expect(far(4)).toBe(0);
});

test('the pen of a line is a whole number of samples wide and at least 1 px', () => {
  // twips to samples: 20 twips are 1 px, a sample is 5 twips
  const TW = { a: 1 / 5, b: 0, c: 0, d: 1 / 5, tx: 0, ty: 0 };
  expect(penWidth(1, false, TW, 'flash')).toBe(4);
  expect(penWidth(20, false, TW, 'flash')).toBe(4);
  expect(penWidth(25, false, TW, 'flash')).toBe(5);
  expect(penWidth(50, false, TW, 'flash')).toBe(10);
  // pixel hinting: whole px
  expect(penWidth(50, true, TW, 'flash')).toBe(8);
});

test('the pen width rounds the vector, its length and the product as the plugin does', () => {
  // iosys_d3_nekomiko root frame 649: a line of 80 twips under a scale of 0.7335 x 2.3123. The vector rounds to
  // (12, 37), its length to 39, and 39 / sqrt(2) to 28 samples (the true width is 27.45 samples)
  const M = { a: 0.7335052490234375 / 5, b: 0, c: 0, d: 2.31231689453125 / 5, tx: 0, ty: 0 };
  expect(penWidth(80, false, M, 'flash')).toBe(28);
  expect(penWidth(165, false, M, 'flash')).toBe(57);
});

test('the exact pen keeps the fraction of the width, and two lines at different places step at different widths', () => {
  const TW = { a: 1 / 5, b: 0, c: 0, d: 1 / 5, tx: 0, ty: 0 };
  expect(penWidth(77, false, TW, 'exact')).toBeCloseTo(15.4);
  expect(penWidth(10, false, TW, 'exact')).toBe(4);
  // the rows that a long horizontal line at y (samples) covers, with an exact pen t samples wide
  const rows = (y: number, t: number) => {
    const st = new Stroker(7);
    st.stroke([0, 0, y, 1, 400, y], undefined, 0, { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, t, style({}), 'exact');
    const f = st.edges.fill(true);
    let n = 0;
    for (let r = y - 20; r < y + 20; r++) if (covers(f, 200, Math.floor(r))) n++;
    return n;
  };
  const a: number[] = [], b: number[] = [];
  // centres off the half samples: a side on a half rounds to even, so a centre on a whole sample steps by 2 there
  for (let t = 14; t <= 16; t += 0.25) { a.push(rows(100.1, t)); b.push(rows(100.4, t)); }
  // each line gets wider with the pen, one sample at a time
  for (const s of [a, b]) for (let i = 1; i < s.length; i++) expect(s[i]! - s[i - 1]!).toBeOneOf([0, 1]);
  // the two lines do not step at the same widths
  expect(a).not.toEqual(b);
});

test('a long line along the px grid moves to the px grid, a short one stays', () => {
  const span = (x: number, t: number, length: number) => { const v = xs(tris([0, x, 0, 1, x, length], t, style({}))); return [Math.min(...v), Math.max(...v)]; };
  // 1 px wide: the px middle. Sample 99 is in px 24 (samples 96 to 100), sample 100 in px 25
  expect(span(99, 4, 400)).toEqual([96, 100]);
  expect(span(100, 4, 400)).toEqual([100, 104]);
  // 5 samples wide: 2 to each side, and it does not move
  expect(span(99, 5, 400)).toEqual([97, 101]);
  // 2 px wide: the nearest px edge
  expect(span(97, 8, 400)).toEqual([92, 100]);
  expect(span(98, 8, 400)).toEqual([96, 104]);
  // 3 px long or less: it stays
  expect(span(99, 4, 12)).toEqual([97, 101]);
  expect(span(99, 4, 13)).toEqual([96, 100]);
});

test('a long line that moves a sample at a time goes along with the exact pen, and in steps of 1 px with the pen of Flash Player', () => {
  // the left side of an upright line 3 px wide, as it moves right by a sample (1/4 px) a time
  const left = (pen: 'flash' | 'exact') => Array.from({ length: 9 }, (_, tx) => {
    const st = new Stroker(7);
    st.stroke([0, 100, 0, 1, 100, 400], undefined, 0, { a: 1, b: 0, c: 0, d: 1, tx, ty: 0 }, 12, style({}), pen);
    const f = st.edges.fill(true);
    let x = 80;
    while (!covers(f, x + 0.5, 200)) x++;
    return x - 94;
  });
  expect(left('flash')).toEqual([2, 2, 2, 2, 6, 6, 6, 6, 10]);
  expect(left('exact')).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
});

test('a miter join is drawn only where the two edges still meet after they moved to the px grid', () => {
  const box = (o: number): PathData => [0, o, o, 1, o + 100, o, 1, o + 100, o + 100, 1, o, o + 100, 1, o, o];
  const s = style({ join: 'miter' });
  // on the px middle no edge moves: the top right corner (198, 98) has its tip at (200, 96)
  expect(covers(tris(box(98), 4, s), 199.7, 96.3)).toBe(true);
  // one sample off: each edge moves in one direction only, the ends differ, and the join is a line from (199, 96)
  // to (200, 99)
  expect(covers(tris(box(99), 4, s), 199.7, 96.3)).toBe(false);
  expect(covers(tris(box(99), 4, s), 199.5, 98.5)).toBe(true);
  // the first corner of the box that moved is no join: the path does not close there, it has two caps
  expect(covers(tris(box(99), 4, s), 96.3, 96.3)).toBe(false);
});

test('pixel hinting moves every point to the px grid', () => {
  // a diagonal line: both ends go to px middles, (98, 98) and (202, 150); the end cap runs through (202, 150)
  const v = tris([0, 97, 97, 1, 203, 151], 4, style({ pixelHinting: true }));
  expect(covers(v, 98, 98)).toBe(true);
  expect(covers(v, 201, 150)).toBe(true);
  expect(covers(v, 203, 150)).toBe(false);
});
