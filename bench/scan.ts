// Bench of the fill scanner (src/scan.ts, in WebAssembly where it runs): 40 stars and circles at a new scale each run,
// as fills that zoom (a still fill hits the cache of the renderer).
import type { PathData } from '../src/format/doc';
import type * as Scan from '../src/scan';
import { circle, star } from './movie';
import type { Bench } from './types';

interface State {
  scan: typeof Scan;
  paths: PathData[];
  k: number;
}

export const bench: Bench<'none', State> = {
  id: 'swf.scan',
  needs: 'none',
  async setup() {
    const paths = Array.from({ length: 40 }, (_, i) => (i % 2 ? circle(2000 + i * 100) : star(20 + i * 4, 2000 + i * 100, 0.5)));
    return { scan: await import('../src/scan'), paths, k: 0 };
  },
  run(s) {
    s.k = (s.k + 1) % 60;
    const m = 0.2 + s.k * 0.002;
    for (const p of s.paths) s.scan.scanFill(p, undefined, 0, m, m / 3, -m / 3, m, true, 0);
  },
  // the rectangles are garbage
  dispose() {},
};
