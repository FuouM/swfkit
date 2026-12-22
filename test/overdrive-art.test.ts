// The shape helpers of the 16:9 mod of lroom_overdrive (mods/lroom_overdrive/art.ts), on small shapes.
import { expect, test } from 'bun:test';
import { draw, edit, longer, room } from '../mods/lroom_overdrive/art';
import { pathBox, solid } from '../mods/kit';
import type { Shape } from '../src/format/doc';

const line = (d: string): Shape => ({ ...solid([], [1, 2, 3, 255]), bounds: { xmin: 0, xmax: 0, ymin: 0, ymax: 0 }, paths: [{ kind: 'line', style: 0, path: draw(d) }] });

test('draw reads drawing commands in px and closes a contour at its start', () => {
  expect(draw('M 1 2 L 3 -4.5 Q 5 6 7 8 Z')).toEqual([0, 20, 40, 1, 60, -90, 2, 100, 120, 140, 160, 1, 20, 40]);
  expect(() => draw('M 1')).toThrow();
});

test('edit changes a run of path data and throws when the run is not there', () => {
  const s = edit(line('M 0 0 L 10 0 L 10 10 L 0 10'), 0, 'L 10 0 L 10 10', 'M 10 10');
  expect(s.paths[0]!.path).toEqual(draw('M 0 0 M 10 10 L 0 10'));
  expect(() => edit(s, 0, 'L 99 99', '')).toThrow();
});

test('longer moves the outer end of each line out and keeps the inner end', () => {
  const s = longer(line('M 0 0 L 30 40 M 0 0 L -10 0'), 50);
  expect(s.paths[0]!.path).toEqual(draw('M 0 0 L 60 80 M 0 0 L -60 0'));
});

test('room repeats the folds of the curtain at its end and takes the walls out to the left', () => {
  const box = (x0: number, x1: number) => `M ${x0} 0 L ${x1} 0 L ${x1} 50 L ${x0} 50 Z`;
  const s: Shape = {
    ...line('M 0 0'),
    bounds: { xmin: -2000, xmax: 2000, ymin: 0, ymax: 1000 },
    paths: [
      ...[box(-100, 0), box(-100, 10), box(-100, 20)].map((d) => ({ kind: 'fill' as const, style: 0, path: draw(d) })),
      { kind: 'fill', style: 0, path: draw(box(40, 100)) },
      { kind: 'fill', style: 0, path: draw(`${box(40, 50)} ${box(70, 80)}`) },
      { kind: 'line', style: 0, path: draw('M 60 0 L 100 0 L 100 50') },
    ],
  };
  const r = room(s, [60, 100], [3, 4, 5], 'L 100 50', -150);
  expect(r.paths.slice(0, 3).map((p) => pathBox(p.path).xmin)).toEqual([-3000, -3000, -3000]);
  expect(pathBox(r.paths[5]!.path)).toEqual({ xmin: 2000, xmax: 2800, ymin: 0, ymax: 1000 });
  expect(pathBox(r.paths[6]!.path)).toEqual({ xmin: 2200, xmax: 2400, ymin: 0, ymax: 1000 });
  expect(r.paths[7]!.path).toEqual(draw('M 60 0 L 100 0'));
});
