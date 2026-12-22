// The tools that continue cut art past the side of the stage (mods/iosys_d3_nekomiko/edges.ts).
import { expect, test } from 'bun:test';
import { clipPath, extendEdge, fillGrid } from '../mods/iosys_d3_nekomiko/edges';
import { circle, pathBox, rect } from '../mods/kit';
import type { DrawPath, PathData, Shape } from '../src/format/doc';

const shapeWith = (...paths: DrawPath[]): Shape => ({ kind: 'shape', id: 1, bounds: { xmin: 0, xmax: 1000, ymin: 0, ymax: 1000 }, fills: [], lines: [], paths });
const fill = (path: PathData): DrawPath => ({ kind: 'fill', style: 0, path });
const line = (path: PathData): DrawPath => ({ kind: 'line', style: 0, path });

test('a slanted beam goes on past the cut in its own direction', () => {
  // a beam that rises 100 on 1000 twips, 200 high, cut at x 1000
  const s = extendEdge(shapeWith(fill([0, 0, 500, 1, 1000, 400, 1, 1000, 600, 1, 0, 700, 1, 0, 500])), 1, 970, 500);
  expect(s.paths[0]!.path).toEqual([0, 0, 500, 1, 1000, 400, 1, 1500, 350, 1, 1500, 550, 1, 1000, 600, 1, 0, 700, 1, 0, 500]);
  expect(s.bounds.xmax).toBe(1500);
});

test('two edges that meet past the cut end there in a point', () => {
  const s = extendEdge(shapeWith(fill([0, 0, 0, 1, 1000, 400, 1, 1000, 600, 1, 0, 1000, 1, 0, 0])), 1, 970, 5000);
  expect(s.paths[0]!.path).toEqual([0, 0, 0, 1, 1000, 400, 1, 1250, 500, 1, 1000, 600, 1, 0, 1000, 1, 0, 0]);
});

test('a line goes on past the cut, and a line along the cut goes', () => {
  const s = extendEdge(shapeWith(line([0, 1000, 300, 1, 0, 200]), line([0, 0, 0, 1, 0, 900])), -1, 30, 100);
  expect(s.paths[0]!.path).toEqual([0, 1000, 300, 1, 0, 200, 1, -100, 190]);
  expect(s.paths[1]!.path).toEqual([]);
});

test('art off the cut keeps its points', () => {
  const path = rect({ xmin: 100, xmax: 900, ymin: 0, ymax: 100 });
  expect(extendEdge(shapeWith(fill(path)), 1, 970, 500).paths[0]!.path).toEqual(path);
});

test('clipPath keeps one side of a curve', () => {
  const p = clipPath(fill(circle(0, 0, 100)), 1, 0);
  const b = pathBox(p.path);
  expect(b.xmin).toBe(0);
  expect(b.xmax).toBeGreaterThanOrEqual(99);
  expect(Math.abs(b.ymin + 100)).toBeLessThanOrEqual(2);
});

test('fillGrid adds dots only at the free places of a slanted grid', () => {
  const dots: PathData[] = [];
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) dots.push(circle(i * 100 + j * 20, j * 100 - i * 20, 10));
  const more = fillGrid(dots, { xmin: -600, xmax: 600, ymin: -600, ymax: 600 }, 130);
  const at = [...dots, ...more].map((c) => { const b = pathBox(c); return [(b.xmin + b.xmax) / 2, (b.ymin + b.ymax) / 2] as const; });
  expect(more.length).toBeGreaterThan(50);
  for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(90);
});
