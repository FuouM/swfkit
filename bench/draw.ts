// Bench of the Canvas2D renderer (src/draw.ts): tick 30 of the synthetic movie (bench/movie.ts) drawn into the frame of
// the host. The host clears the context before each run.
import type { Matrix } from '../src/format/doc';
import type { SwfRenderer } from '../src/draw';
import { benchMovie } from './movie';
import type { Bench } from './types';

interface State {
  ctx: CanvasRenderingContext2D;
  r: SwfRenderer;
  view: Matrix;
  px: number;
}

export const bench: Bench<'canvas2d', State> = {
  id: 'swf.draw',
  needs: 'canvas2d',
  async setup({ ctx, width, height }) {
    const [{ SwfPlayer }, { SwfRenderer }] = await Promise.all([import('../src/play'), import('../src/draw')]);
    const player = new SwfPlayer(benchMovie());
    const s = Math.min(width / 10240, height / 7680);
    return { ctx, r: new SwfRenderer(player, { images: new Map(), videos: new Map() }), view: { a: s, b: 0, c: 0, d: s, tx: (width - 10240 * s) / 2, ty: 0 }, px: s * 20 };
  },
  run(s) {
    s.r.draw(s.ctx, 30, s.view, s.px);
  },
  // the renderer holds no GPU or DOM resources
  dispose() {},
};
