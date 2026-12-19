// Bench of the GPU renderer (src/gpu.ts): the frame of the swf.draw bench (bench/draw.ts) drawn on the GPU, so the two
// benches compare the renderers on the same frame. The covered samples of each fill build at the first run (src/scan.ts).
import type * as THREE from 'three';
import type { Matrix } from '../src/format/doc';
import type { SwfGpuRenderer } from '../src/gpu';
import { benchMovie } from './movie';
import type { Bench } from './types';

interface State {
  target: THREE.WebGLRenderTarget;
  r: SwfGpuRenderer;
  view: Matrix;
  px: number;
}

export const bench: Bench<'webgl', State> = {
  id: 'swf.gpu',
  needs: 'webgl',
  async setup({ renderer, width, height, target }) {
    const [{ SwfPlayer }, { SwfGpuRenderer }] = await Promise.all([import('../src/play'), import('../src/gpu')]);
    const player = new SwfPlayer(benchMovie());
    const s = Math.min(width / 10240, height / 7680);
    const r = new SwfGpuRenderer(renderer, player, { images: new Map(), videos: new Map() }, width, height);
    r.warm();
    return { target, r, view: { a: s, b: 0, c: 0, d: s, tx: (width - 10240 * s) / 2, ty: 0 }, px: s * 20 };
  },
  run(s) {
    s.r.begin([0, 0, 0, 255]);
    s.r.draw(30, s.view, s.px);
    s.r.end(s.target);
  },
  dispose(s) {
    s.r.dispose();
  },
};
