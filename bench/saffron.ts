// Bench of advanced anti-aliased text (src/saffron.ts): the coverage bitmap of a 40-glyph static text, made again each
// run at a new scale (the CPU work of a text that zooms; a still text hits the cache of the renderer).
import type { Font, StaticText } from '../src/format/doc';
import type * as Saffron from '../src/saffron';
import type { Bench } from './types';

/** A font of one ring glyph (a square with a square hole and a curved corner), 1024 units per em. */
function ringFont(): Font {
  const glyph = [0, 100, -700, 1, 700, -700, 2, 900, -700, 900, -500, 1, 900, 0, 1, 100, 0, 1, 100, -700, 0, 300, -500, 1, 300, -200, 1, 700, -200, 1, 700, -500, 1, 300, -500];
  return { kind: 'font', id: 1, name: 'ring', em: 1024, bold: false, italic: false, glyphs: [glyph], codes: [65] };
}

interface State {
  saffron: typeof Saffron;
  font: Font;
  text: StaticText;
  k: number;
}

export const bench: Bench<'none', State> = {
  id: 'swf.saffron',
  needs: 'none',
  async setup() {
    const saffron = await import('../src/saffron');
    const font = ringFont();
    const text: StaticText = {
      kind: 'text', id: 2, bounds: { xmin: 0, ymin: -480, xmax: 20000, ymax: 0 }, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
      runs: [{ font: 1, color: [255, 255, 255, 255], height: 480, x: 0, y: 0, glyphs: Array.from({ length: 40 }, () => [0, 500] as [number, number]) }],
      csm: { grid: 'subpixel', thickness: 0, sharpness: 0 },
    };
    return { saffron, font, text, k: 0 };
  },
  run(s) {
    s.k = (s.k + 1) % 60;
    const scale = 0.05 + s.k * 0.001;
    s.saffron.saffronText(s.text, s.text.csm!, { a: scale, b: 0, c: 0, d: scale, tx: 10, ty: 40 }, undefined, () => s.font, { lcd: false, version: 8 });
  },
  // the bitmaps are garbage
  dispose() {},
};
