// Bench of the symbol library (src/library.ts): a display list of the synthetic movie (bench/movie.ts) as a scene
// builds it. 60 layers of the spinning-star sprite (each on its own tick, every fifth with a glow), a mask and a morph,
// drawn on the GPU into the frame of the host.
import type * as THREE from 'three';
import type { Matrix } from '../src/format/doc';
import type { SwfLibrary } from '../src/library';
import { benchMovie } from './movie';
import type { Bench } from './types';

interface State {
  target: THREE.WebGLRenderTarget;
  lib: SwfLibrary;
  view: Matrix;
  px: number;
  tick: number;
}

export const bench: Bench<'webgl', State> = {
  id: 'swf.library',
  needs: 'webgl',
  async setup({ renderer, width, height, target }) {
    const [{ SwfLibrary }, { fitView }] = await Promise.all([import('../src/library'), import('../src/geom')]);
    const doc = benchMovie();
    const lib = new SwfLibrary(renderer, width, height, doc, { images: new Map(), videos: new Map() }, { star: 10, morph: 3, disc: 4 });
    const view = fitView(doc.stage, width, height);
    return { target, lib, view, px: view.a * 20, tick: 0 };
  },
  run(s) {
    s.tick++;
    const layers = [
      { sym: 'disc', depth: 1, at: { x: 256, y: 192 }, mask: 70 },
      ...Array.from({ length: 60 }, (_, i) => ({
        sym: 'star', depth: 2 + i, tick: s.tick + i,
        at: { x: 30 + (i % 10) * 50, y: 40 + Math.floor(i / 10) * 60, sx: 0.5, sy: 0.5, rot: (s.tick * 3 + i * 7) % 360 },
        ...(i % 5 === 0 ? { filters: [{ type: 'glow' as const, color: [255, 255, 255, 255] as [number, number, number, number], blurX: 8, blurY: 8, strength: 2, inner: false, knockout: false, passes: 1 }] } : {}),
      })),
      { sym: 'morph', depth: 80, at: { x: 256, y: 192 }, ratio: (s.tick % 60) / 60 },
    ];
    s.lib.renderer.begin([0, 0, 0, 255]);
    s.lib.draw(layers, s.view, s.px);
    s.lib.renderer.end(s.target);
  },
  dispose(s) {
    s.lib.dispose();
  },
};
