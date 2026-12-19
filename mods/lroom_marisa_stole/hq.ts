// High-quality vector art for Marisa Stole the Precious Thing:
// - Flag of Tibet (shape 349, ticks 1971..1985): converted from Wikimedia Commons File:Flag_of_Tibet.svg
//   (Public Domain, PD Mark 1.0), cropped to remove the yellow border and colour-matched to bitmap 348.
// - Flag of the United Kingdom (shape 354, ticks 1992..2006): exact geometric Union Jack (Public Domain),
//   colour-matched to bitmap 353.
// - Library background (shape 625, ticks 2796..3050): vector bookshelves, cornice, pillars and dark back wall
//   matching bitmap 624, extended across [-6400..6400] for 16:9 wide.
import type { PathData, Rgba, Shape } from '../../src/format/doc';
import { defineMod } from '../../src/mod';
import { rect } from '../kit';
import { TIBET_FLAG } from './tibet';

const TIBET = 349;
const UK = 354;
const LIBRARY = 625;

/** Polygon helper (twips). */
function poly(pts: readonly (readonly [number, number])[]): PathData {
  const [x0, y0] = pts[0]!;
  return [0, x0, y0, ...pts.slice(1).flatMap(([x, y]) => [1, x, y]), 1, x0, y0];
}

/** Exact geometric Union Jack in [-4999, -2899, 4999, 2899] (colour-matched to bitmap 353). */
function ukFlag(): Shape {
  const W = 4999, H = 2899;
  const BLUE: Rgba = [0, 36, 125, 255];
  const WHITE: Rgba = [255, 255, 255, 255];
  const RED: Rgba = [207, 21, 43, 255];
  // Diagonal slope H/W = 2899/4999; St Andrew half-width ~ 580 along y (1000 along x)
  const dx = 1000, dy = 580;
  // St Patrick half-width ~ 193 along y (333 along x), counterchanged on each quadrant
  const rx = 333, ry = 193;
  return {
    kind: 'shape',
    id: 0,
    bounds: { xmin: -W, xmax: W, ymin: -H, ymax: H },
    fills: [
      { type: 'solid', color: BLUE },
      { type: 'solid', color: WHITE },
      { type: 'solid', color: RED },
    ],
    lines: [],
    paths: [
      { kind: 'fill', style: 0, path: rect({ xmin: -W, ymin: -H, xmax: W, ymax: H }) },
      // White St Andrew's saltire
      {
        kind: 'fill',
        style: 1,
        path: [
          ...poly([[-W, -H], [-W + dx, -H], [W, H - dy], [W, H], [W - dx, H], [-W, -H + dy]]),
          ...poly([[W, -H], [W, -H + dy], [-W + dx, H], [-W, H], [-W, H - dy], [W - dx, -H]]),
        ],
      },
      // Red St Patrick's saltire (counterchanged)
      {
        kind: 'fill',
        style: 2,
        path: [
          ...poly([[-W, -H], [0, 0], [-rx, 0], [-W, -H + ry]]),
          ...poly([[W, -H], [W, -H + ry], [0, 0], [W - rx, -H]]),
          ...poly([[W, H], [0, 0], [rx, 0], [W, H - ry]]),
          ...poly([[-W, H], [-W, H - ry], [0, 0], [-W + rx, H]]),
        ],
      },
      // White St George's fimbriation (separate DrawPaths so even-odd fill does not cut the intersection)
      { kind: 'fill', style: 1, path: rect({ xmin: -966, ymin: -H, xmax: 966, ymax: H }) },
      { kind: 'fill', style: 1, path: rect({ xmin: -W, ymin: -966, xmax: W, ymax: 966 }) },
      // Red St George's cross
      { kind: 'fill', style: 2, path: rect({ xmin: -580, ymin: -H, xmax: 580, ymax: H }) },
      { kind: 'fill', style: 2, path: rect({ xmin: -W, ymin: -580, xmax: W, ymax: 580 }) },
    ],
  };
}

/** Vector library background matching bitmap 624 inside [-4800..4800, -2000..2000] and extended to [-6400..6400]. */
function libraryBg(): Shape {
  const X = 6400, Y = 2000;
  const WALL: Rgba = [42, 42, 44, 255];
  const DARK_WOOD: Rgba = [58, 54, 46, 255];
  const WOOD: Rgba = [88, 78, 56, 255];
  const SHELF_BG: Rgba = [32, 30, 28, 255];
  const BOOKS: readonly Rgba[] = [
    [116, 56, 56, 255],
    [58, 76, 108, 255],
    [62, 92, 66, 255],
    [118, 104, 62, 255],
    [88, 62, 92, 255],
    [52, 88, 92, 255],
    [76, 62, 52, 255],
  ];
  const fills: Shape['fills'] = [
    { type: 'solid', color: WALL },
    { type: 'solid', color: SHELF_BG },
    { type: 'solid', color: DARK_WOOD },
    { type: 'solid', color: WOOD },
    ...BOOKS.map((color) => ({ type: 'solid' as const, color })),
  ];
  const paths: Shape['paths'] = [
    // Back wall
    { kind: 'fill', style: 0, path: rect({ xmin: -X, ymin: -Y, xmax: X, ymax: Y }) },
  ];

  // Perspective bookcase bay from x0 to x1 (x0 < x1); y scales toward vanishing point (0, -200)
  const yAt = (x: number, yRef: number) => {
    const t = Math.min(1.25, Math.abs(x) / 4800);
    return -200 + (yRef + 200) * (0.48 + 0.56 * t);
  };
  const bay = (x0: number, x1: number, rows: number, seed: number, dim = false) => {
    const y0Top = yAt(x0, -1850), y0Bot = yAt(x0, 2000);
    const y1Top = yAt(x1, -1850), y1Bot = yAt(x1, 2000);
    // Dark shelf backing
    paths.push({ kind: 'fill', style: 1, path: poly([[x0, y0Top], [x1, y1Top], [x1, y1Bot], [x0, y0Bot]]) });
    // Book rows
    const cols = Math.max(4, Math.round(Math.abs(x1 - x0) / 140));
    for (let r = 0; r < rows; r++) {
      const f0 = r / rows + 0.015;
      const f1 = (r + 1) / rows - 0.03;
      for (let c = 0; c < cols; c++) {
        const u0 = c / cols;
        const u1 = (c + 1) / cols - 0.04 / cols;
        const bx0 = x0 + (x1 - x0) * u0;
        const bx1 = x0 + (x1 - x0) * u1;
        const hVar = ((seed * 17 + r * 31 + c * 13) % 5) * 0.025;
        const top0 = yAt(bx0, -1850) + (yAt(bx0, 2000) - yAt(bx0, -1850)) * (f0 + hVar);
        const bot0 = yAt(bx0, -1850) + (yAt(bx0, 2000) - yAt(bx0, -1850)) * f1;
        const top1 = yAt(bx1, -1850) + (yAt(bx1, 2000) - yAt(bx1, -1850)) * (f0 + hVar);
        const bot1 = yAt(bx1, -1850) + (yAt(bx1, 2000) - yAt(bx1, -1850)) * f1;
        const style = dim ? 2 : 4 + ((seed + r * 3 + c * 5) % BOOKS.length);
        paths.push({ kind: 'fill', style, path: poly([[bx0, top0], [bx1, top1], [bx1, bot1], [bx0, bot0]]) });
      }
      // Horizontal shelf plank
      const sf = (r + 1) / rows;
      const sy0a = y0Top + (y0Bot - y0Top) * (sf - 0.025);
      const sy0b = y0Top + (y0Bot - y0Top) * (sf + 0.015);
      const sy1a = y1Top + (y1Bot - y1Top) * (sf - 0.025);
      const sy1b = y1Top + (y1Bot - y1Top) * (sf + 0.015);
      paths.push({ kind: 'fill', style: 3, path: poly([[x0, sy0a], [x1, sy1a], [x1, sy1b], [x0, sy0b]]) });
    }
    // Vertical bay frame posts
    const pw = Math.sign(x1 - x0) * 55;
    paths.push({ kind: 'fill', style: 2, path: poly([[x0, y0Top], [x0 + pw, y0Top], [x0 + pw, y0Bot], [x0, y0Bot]]) });
    paths.push({ kind: 'fill', style: 2, path: poly([[x1 - pw, y1Top], [x1, y1Top], [x1, y1Bot], [x1 - pw, y1Bot]]) });
  };

  // Distant center-back bookshelves behind pillars
  bay(-1400, -450, 5, 1, true);
  bay(-450, 450, 5, 2, true);
  bay(450, 1400, 5, 3, true);
  // Central wooden cornice & vertical pillars
  paths.push({ kind: 'fill', style: 3, path: rect({ xmin: -1650, ymin: -1180, xmax: 1650, ymax: -1040 }) });
  for (const px of [-1480, -480, 380, 1380]) {
    paths.push({ kind: 'fill', style: 2, path: rect({ xmin: px, ymin: -1040, xmax: px + 110, ymax: Y }) });
  }
  // Upper dark mezzanine gallery shelves above cornice
  paths.push({ kind: 'fill', style: 1, path: rect({ xmin: -1800, ymin: -Y, xmax: 1800, ymax: -1180 }) });
  for (let r = 0; r < 2; r++) {
    const sy = -1920 + r * 360;
    paths.push({ kind: 'fill', style: 3, path: rect({ xmin: -1800, ymin: sy + 300, xmax: 1800, ymax: sy + 340 }) });
  }
  // Left & right receding main bookcases (extended to ±6400 for wide)
  bay(-6400, -4800, 6, 4);
  bay(-4800, -3300, 6, 5);
  bay(-3300, -2100, 6, 6);
  bay(-2100, -1400, 6, 7);
  bay(1400, 2100, 6, 8);
  bay(2100, 3300, 6, 9);
  bay(3300, 4800, 6, 10);
  bay(4800, 6400, 6, 11);

  return { kind: 'shape', id: 0, bounds: { xmin: -X, xmax: X, ymin: -Y, ymax: Y }, fills, lines: [], paths };
}

export default defineMod({
  id: 'hq',
  title: 'HQ (vector art)',
  movie: 'lroom_marisa_stole',
  load: (define) => {
    const swaps = new Map<number, number>([
      [TIBET, define(TIBET_FLAG).id],
      [UK, define(ukFlag()).id],
      [LIBRARY, define(libraryBg()).id],
    ]);
    return (_tick, f) => f.swap(swaps);
  },
});
