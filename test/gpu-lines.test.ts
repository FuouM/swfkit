// The lines of the GPU renderer: the outline of a line that moves is found once for each place in a px, and an object
// outside the picture does not draw. three.js draws into a stub that keeps the rectangles.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import type * as THREE from 'three';
import type { Matrix, Shape, SwfDoc } from '../src/format/doc';
import { SwfGpuRenderer } from '../src/gpu';
import { object } from '../src/mod';
import { SwfPlayer, type Instance } from '../src/play';
import { Stroker } from '../src/stroker';

/** A triangle with a line around it (twips). */
const TRIANGLE = [0, 0, 0, 1, 400, 100, 1, 130, 370, 1, 0, 0];
const shape: Shape = {
  kind: 'shape', id: 1, bounds: { xmin: -20, ymin: -20, xmax: 420, ymax: 390 }, fills: [{ type: 'solid', color: [255, 0, 0, 255] }],
  lines: [{ width: 20, color: [0, 0, 0, 255], startCap: 'round', endCap: 'round', join: 'round', miter: 3, noHScale: false, noVScale: false, pixelHinting: false, noClose: false }],
  paths: [{ kind: 'fill', style: 0, path: TRIANGLE }, { kind: 'line', style: 0, path: TRIANGLE }],
};
const doc = {
  swfVersion: 8, fps: 60, stage: { x: 0, y: 0, width: 2000, height: 2000 }, background: [255, 255, 255, 255],
  characters: { 1: shape }, scripts: {}, root: { frames: [{ ops: [] }] },
} as unknown as SwfDoc;
const VIEW: Matrix = { a: 1 / 20, b: 0, c: 0, d: 1 / 20, tx: 0, ty: 0 };

let strokes = 0, rects = 0;
const stroke = Stroker.prototype.stroke;
beforeEach(() => {
  strokes = 0;
  Stroker.prototype.stroke = function (...a) { strokes++; stroke.apply(this, a); };
});
afterEach(() => { Stroker.prototype.stroke = stroke; });

function renderer() {
  const gl = {
    autoClear: true, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, setRenderTarget() {},
    render(s: THREE.Scene) {
      for (const m of s.children as THREE.Mesh[]) if (m.geometry.getAttribute('rect')) rects += (m.geometry as THREE.InstancedBufferGeometry).instanceCount;
    },
  } as unknown as THREE.WebGLRenderer;
  return new SwfGpuRenderer(gl, new SwfPlayer(doc), { images: new Map(), videos: new Map() }, 100, 100);
}

/** Draws the shape at (x, y) samples; returns the rectangles drawn. */
function draw(r: SwfGpuRenderer, x: number, y: number): number {
  const root: Instance = { ...object({ char: 1, depth: 0 }), children: new Map([[1, object({ char: 1, depth: 1, matrix: { a: 1, b: 0, c: 0, d: 1, tx: x * 5, ty: y * 5 } })]]) };
  rects = 0;
  r.begin([0, 0, 0, 255]);
  r.drawList(root, VIEW, 1);
  r.end({} as THREE.WebGLRenderTarget);
  return rects;
}

test('a line that moves is stroked once for each place in a px', () => {
  const r = renderer();
  for (let k = 0; k < 40; k++) expect(draw(r, 40 + k, 60 + 4 * k)).toBeGreaterThan(0);
  expect(strokes).toBe(4);
  for (let k = 0; k < 40; k++) draw(r, 40 + 4 * k, 60 + k);
  expect(strokes).toBe(7);
});

test('an object outside the picture does not draw', () => {
  const r = renderer();
  expect(draw(r, 100, 100)).toBeGreaterThan(0);
  for (const [x, y] of [[-200, 100], [600, 100], [100, -200], [100, 600]] as const) expect(draw(r, x, y)).toBe(0);
  // a part of it inside still draws
  expect(draw(r, -40, 100)).toBeGreaterThan(0);
});
