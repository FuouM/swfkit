// The shape helpers of the 16:9 mod of chirumiru (mods/chirumiru/art.ts), on small shapes.
import { expect, test } from 'bun:test';
import { draw, moreStripes, redraw, zoomed } from '../mods/chirumiru/art';
import { pathBox, rect, solid } from '../mods/kit';
import type { Shape } from '../src/format/doc';

const box = (xmin: number, xmax: number, ymin: number, ymax: number) => rect({ xmin, xmax, ymin, ymax });
const shape = (...boxes: number[][]): Shape => ({ ...solid(boxes.map((p) => p), [1, 2, 3, 255]), id: 7 });

test('moreStripes repeats the stripes at the period and keeps their width', () => {
  const s = moreStripes(shape(box(-40, -20, -10, 10), box(10, 30, -10, 10)), 100, 2);
  expect(s.bounds).toEqual({ xmin: -140, xmax: 130, ymin: -20, ymax: 20 });
});

test('redraw changes a run of path data and throws when the run is not there', () => {
  const s = shape(box(0, 10, 0, 10));
  const p = s.paths[0]!.path;
  const r = redraw(s, { char: 7, edits: [{ path: 0, from: p.slice(0, 3), to: [0, -50, p[2]!] }] });
  expect(pathBox(r.paths[0]!.path).xmin).toBe(-50);
  expect(() => redraw(s, { char: 7, edits: [{ path: 0, from: [9, 9, 9], to: [] }] })).toThrow();
});

test('zoomed grows about a point, takes the top of path 0 up and keeps the contours that `keep` names', () => {
  const s: Shape = {
    ...shape(box(-100, 100, -100, 100)),
    paths: [
      { kind: 'fill', style: 0, path: box(-100, 100, -100, 100) },
      { kind: 'fill', style: 0, path: [...box(-10, 10, -10, 10), ...box(50, 52, 0, 2)] },
    ],
  };
  const z = zoomed(s, 2, [0, 0], -900, (path, width) => path === 1 && width > 5);
  expect(pathBox(z.paths[0]!.path)).toEqual({ xmin: -200, xmax: 200, ymin: -900, ymax: 200 });
  expect(pathBox(z.paths[1]!.path)).toEqual({ xmin: -10, xmax: 10, ymin: -10, ymax: 10 });
  expect(pathBox(z.paths[2]!.path)).toEqual({ xmin: 100, xmax: 104, ymin: 0, ymax: 4 });
});

test('draw reads drawing commands in px and closes a contour at its start', () => {
  expect(draw('M 1 2 L 3 -4.5 Q 5 6 7 8 Z')).toEqual([0, 20, 40, 1, 60, -90, 2, 100, 120, 140, 160, 1, 20, 40]);
  expect(() => draw('M 1')).toThrow();
});
