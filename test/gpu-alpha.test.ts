// Fills with alpha in the GPU renderer: each reads a copy of the target under its box. Fills that do not meet share one
// render of the target; a fill over one that waits renders that one first. three.js draws into a stub.
import { expect, test } from 'bun:test';
import type * as THREE from 'three';
import type { Shape, SwfDoc } from '../src/format/doc';
import { SwfGpuRenderer } from '../src/gpu';
import { object } from '../src/mod';
import { SwfPlayer, type Instance } from '../src/play';

const shape: Shape = {
  kind: 'shape', id: 1, bounds: { xmin: 0, ymin: 0, xmax: 200, ymax: 200 }, fills: [{ type: 'solid', color: [255, 0, 0, 128] }], lines: [],
  paths: [{ kind: 'fill', style: 0, path: [0, 0, 0, 1, 200, 0, 1, 200, 200, 1, 0, 200, 1, 0, 0] }],
};
const doc = {
  swfVersion: 8, fps: 30, stage: { x: 0, y: 0, width: 2000, height: 2000 }, background: [255, 255, 255, 255],
  characters: { 1: shape }, scripts: {}, root: { frames: [{ ops: [] }] },
} as unknown as SwfDoc;

/** The fills in each render of the target, for squares of 10 px at x `xs` (px). */
function renders(xs: number[]): number[] {
  const out: number[] = [];
  const gl = {
    autoClear: true, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, setRenderTarget() {},
    render(s: THREE.Scene) {
      const n = (s.children as THREE.Mesh[]).filter((m) => m.geometry.getAttribute('rect')).length;
      if (n) out.push(n);
    },
  } as unknown as THREE.WebGLRenderer;
  const r = new SwfGpuRenderer(gl, new SwfPlayer(doc), { images: new Map(), videos: new Map() }, 100, 100);
  const children = xs.map((x, i): [number, Instance] => [i + 1, object({ char: 1, depth: i + 1, matrix: { a: 1, b: 0, c: 0, d: 1, tx: x * 20, ty: 400 } })]);
  r.begin([0, 0, 0, 255]);
  r.drawList({ ...object({ char: 1, depth: 0 }), children: new Map(children) }, { a: 1 / 20, b: 0, c: 0, d: 1 / 20, tx: 0, ty: 0 }, 1);
  r.end({} as THREE.WebGLRenderTarget);
  return out;
}

test('fills with alpha that do not meet draw in one render, one over another in the next', () => {
  expect(renders([0, 30, 60])).toEqual([3]);
  expect(renders([0, 30, 5, 60])).toEqual([2, 2]);
  expect(renders([0, 5, 8])).toEqual([1, 1, 1]);
});
