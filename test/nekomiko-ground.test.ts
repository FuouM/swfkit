import { describe, expect, test } from 'bun:test';
import type { Shape } from '../src/format/doc';
import { tileSides } from '../mods/iosys_d3_nekomiko/edges';
import { pathBox, rect } from '../mods/kit';

const at = (xmin: number, xmax: number) => rect({ xmin, xmax, ymin: 0, ymax: 100 });
// a pattern 1000 twips wide: one figure over the edge (its two halves at the sides) and one in the middle
const pattern: Shape = {
  kind: 'shape', id: 1, bounds: { xmin: 0, ymin: 0, xmax: 1000, ymax: 100 },
  fills: [{ type: 'solid', color: [4, 4, 4, 255] }], lines: [],
  paths: [at(0, 100), at(450, 550), at(900, 1000)].map((path) => ({ kind: 'fill', style: 0, path })),
};

describe('tileSides', () => {
  const s = tileSides(pattern, 200, 40);
  const across = s.paths.map((p) => { const b = pathBox(p.path); return [b.xmin, b.xmax]; });

  test('the neighbours come within `reach`, under the shape, and lap under its edge', () => {
    expect(across.slice(0, 2)).toEqual([[-100, 40], [960, 1100]]);
    expect(s.bounds).toEqual({ xmin: -100, ymin: 0, xmax: 1100, ymax: 100 });
  });

  test('the shape itself stays as it is, on top', () => {
    expect(s.paths.slice(2)).toEqual(pattern.paths);
  });
});
