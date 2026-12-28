// The zodiac of Miracle∞Hinacle as vector art. The movie has it as one bitmap (92, 665 x 665 px): twelve medallions with
// the signs round a golden ring, stars between them, a heart in the middle. All measures here are from least squares fits
// against the px of that bitmap: the signs are the centre lines of their strokes (the drawn signs differ from the
// bitmap by 3 to 5 % of their grey, which is its anti-aliasing and its JPEG noise).
import type { DrawPath, LineStyle, PathData, Rgba, Shape } from '../../src/format/doc';
import { circle, draw, mapPath } from '../kit';

const PAPER: Rgba = [253, 240, 236, 255], WHITE: Rgba = [255, 255, 255, 255], PINK: Rgba = [252, 207, 205, 255];
const GOLD: Rgba = [247, 218, 127, 255], GREY: Rgba = [204, 204, 204, 255];

/** The disc, the golden ring, and a medallion: its distance from the middle and its radii (px). */
const DISC = 330.6, RING = { outer: 197.4, inner: 187.2 }, MEDALLION = { from: 264.5, outer: 67.9, inner: 55.05 };

/** A sign, upright about the middle of its medallion (px): the width of its strokes, their centre lines, circles (x, y, radius)
 *  and a filled tip. */
interface Sign { width: number; lines: readonly string[]; rings?: readonly (readonly [number, number, number])[]; tip?: string }
/** The signs, clockwise from the top. */
const SIGNS: readonly Sign[] = [
  // Capricorn
  { width: 6.25, lines: [
    'M -22.85 -19.45 Q -15.9 -21.8 -13.05 6.45',
    'M -13.45 6.4 Q -8.35 -20.95 -2.65 -19.45 Q -0.15 -22.1 3.55 12.5 Q -2.9 22.25 4.95 10.4 Q 0.35 20.3 -10.55 22.75',
  ], rings: [[12.8, 7.5, 8.25]] },
  // Aquarius
  { width: 6.25, lines: [
    'M -22.15 -2.45 L -11.75 -11.45 L -7 -3.05 L 2.7 -11.4 L 7.5 -2.85 L 17.6 -11.45 L 21.9 -2.35',
    'M -22.2 15.75 L -11.75 6.55 L -6.95 15.1 L 2.65 6.65 L 7.25 15.05 L 17.8 6.75 L 21.8 15.9',
  ] },
  // Pisces
  { width: 5.2, lines: [
    'M -16.9 -22.65 Q -4.95 -14.05 -6.65 6.15 Q -8.25 19.35 -16.7 25.85',
    'M 19.05 -22.6 Q 5.7 -11.9 9.1 9.3 Q 11.45 20.35 18.55 25.75',
    'M -16.8 1.5 L 18.9 1.7',
  ] },
  // Aries
  { width: 5.9, lines: [
    'M -18.9 -2.5 Q -19.25 -2.85 -19.35 -10.4 Q -19.15 -17.5 -12.4 -17.65 Q -0.4 -16.35 1.8 23.85',
    'M 21.95 -2.3 Q 22.45 -3.1 22.55 -10.3 Q 22.05 -17.5 15.05 -17.55 Q 3.1 -14.9 1.25 23.95',
  ] },
  // Taurus
  { width: 5.85, lines: [
    'M -19.7 -22.05 L -8.3 -7',
    'M 24.4 -21.8 L 12.6 -7',
  ], rings: [[1.85, 7.7, 16]] },
  // Gemini
  { width: 5.35, lines: [
    'M -17.5 -18.9 Q -0.95 -9.4 22.8 -18',
    'M -18.1 20.9 Q 4.3 12.15 22.45 21.55',
    'M -7.15 -14.25 L -7.15 16.85',
    'M 12.15 -15.85 L 11.95 15.65',
  ] },
  // Cancer
  { width: 5.85, lines: [
    'M -20.65 -8.6 Q -19.8 -15.95 -3.4 -19.1 Q 11.65 -19.7 21.35 -11.85',
    'M 21.6 2.25 Q 22.45 15.3 -0.45 15.9 Q -11.3 15.75 -20.6 8.55',
  ], rings: [[-12.05, -7.1, 8.7], [12.85, 4, 8.65]] },
  // Leo
  { width: 5.45, lines: ['M -6.8 -6.95 Q -11.6 -28 6.8 -25.7 Q 15.2 -23.8 16.4 -18 Q 18.4 -11.75 13.1 -1.4 Q 5.8 7.7 5.45 13.4 Q 4.85 24.3 14.95 23 Q 17.5 21.9 19.55 20.1'], rings: [[-9.4, 4.2, 10.05]] },
  // Virgo
  { width: 5.5, lines: [
    'M -19.3 -24.7 Q -16.45 -22.05 -14.8 -15.05',
    'M -16.05 13.5 L -15.85 -20.7',
    'M -14.05 -18.65 Q -10.6 -23.1 -8 -24.25 Q -5.45 -25.85 -4.45 -17.4 L -4.45 13.5',
    'M -4.3 -7.55 Q -6.2 -18.6 3.5 -24.35 Q 6.85 -25.35 7.05 -15.6 L 6.9 10.85 Q 5.6 17.2 12.65 22.9',
    'M 7.55 -5.15 Q 11.85 -18.1 17.45 -13 Q 17.6 -12.75 18.4 -10.3 Q 20.4 10.15 -0.55 19.65',
  ] },
  // Libra
  { width: 6.2, lines: [
    'M -23.85 17.3 L 23.95 17.3',
    'M -23.45 5.3 L -8.6 5.3 Q -11.6 0.6 -11.6 -4.6 Q -11.6 -18.4 0.15 -18.4 Q 11.95 -18.4 11.95 -4.6 Q 11.95 0.6 8.95 5.3 L 24 5.3',
  ] },
  // Scorpio
  { width: 6.45, lines: [
    'M -22.05 -24.9 Q -18 -18.15 -18.3 -12.75',
    'M -18.75 15.9 L -18.7 -18.45',
    'M -17.8 -15.7 Q -14.5 -21.55 -9.8 -23.65 Q -5.85 -24.3 -6.75 -0.45 L -6.8 15.9',
    'M -5.3 -15.85 Q -6.75 -15.55 -1.15 -21.6 Q 6.05 -28.9 5.1 -8.4 L 4.95 12.8 Q 6.4 22.15 19.05 21.15',
  ], tip: 'M 15.75 14.8 L 24.5 20.55 L 16.15 26.25 Z' },
  // Sagittarius
  { width: 5.85, lines: [
    'M -20.2 21.2 L 20.3 -18.65',
    'M -16.35 -3.75 L 5.05 17.7',
    'M -1.35 -19.2 L 18.95 -17.15 L 20.45 2.9',
  ] },
];

/** The stars between the first medallion and the one before it: the middle, the radii of the tips and of the notches (px), the turn
 *  (degrees). They have six tips. The other gaps have the same stars. */
const STARS: readonly (readonly [x: number, y: number, tip: number, notch: number, turn: number])[] = [
  [-79.8, -298.5, 20.6, 9.4, 44.9],
  [-110.2, -301.4, 9.2, 4.3, 14.7],
  [-55, -316.3, 9.3, 4.4, 16.3],
  [-72.6, -271.9, 5.6, 2.6, 48.4],
  [-53.1, -203.55, 12.75, 6.15, 44.6],
];

/** The right half of the heart, from its notch to its tip. The left half is its mirror image. */
const HEART = 'M 0 -53.65 Q 14.25 -91.3 51 -83.55 Q 75.1 -75.9 82.45 -54.85 Q 95 -8 30.1 70.3 L 0 104 Z';

/** A circle about (`x`, `y`) (px). `n`: its curves. */
const round = (x: number, y: number, r: number, n: number) => circle(x * 20, y * 20, r * 20, n);

/** Path `p` (twips) turned by `a` (radians) after a move up by `up` (px). */
function turned(p: PathData, a: number, up = 0): PathData {
  const cos = Math.cos(a), sin = Math.sin(a);
  return mapPath(p, (x, y) => [Math.round(x * cos - (y - up * 20) * sin), Math.round(x * sin + (y - up * 20) * cos)]);
}

function star([x, y, tip, notch, turn]: (typeof STARS)[number]): PathData {
  const at = (i: number) => {
    const a = (turn * Math.PI) / 180 + (i * Math.PI) / 6, r = i % 2 ? notch : tip;
    return [(x + r * Math.sin(a)) * 20, (y - r * Math.cos(a)) * 20];
  };
  return Array.from({ length: 13 }, (_, i) => [i ? 1 : 0, ...at(i % 12)]).flat();
}

/** The zodiac, about its middle, at the size of the bitmap. */
export function zodiac(): Shape {
  const colors = [PAPER, WHITE, PINK, GOLD, GREY];
  const paths: DrawPath[] = [];
  const fill = (color: Rgba, ...contours: PathData[]) => paths.push({ kind: 'fill', style: colors.indexOf(color), path: contours.flat() });
  const turns = SIGNS.map((_, i) => (i * Math.PI) / 6);
  const all = (p: PathData, up = 0) => turns.map((a) => turned(p, a, up));

  fill(PAPER, round(0, 0, DISC, 32));
  // a tip of a star can touch the next star: each star of a gap has a path of its own
  for (const s of STARS) fill(GOLD, ...all(star(s)));
  // two medallions almost touch, and all of them reach under the ring
  fill(PINK, ...all(round(0, 0, MEDALLION.outer, 16), MEDALLION.from));
  fill(WHITE, ...all(round(0, 0, MEDALLION.inner, 16), MEDALLION.from));
  fill(GOLD, round(0, 0, RING.outer, 32));
  fill(WHITE, round(0, 0, RING.inner, 32));
  const half = draw(HEART);
  fill(PINK, half, mapPath(half, (x, y) => [-x, y]));

  const lines: LineStyle[] = SIGNS.map((s) => ({
    width: Math.round(s.width * 20), color: GREY, startCap: 'none', endCap: 'none', join: 'bevel', miter: 3, noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
  }));
  SIGNS.forEach((s, i) => {
    const put = (p: PathData) => turned(p, turns[i]!, MEDALLION.from);
    const strokes = [...s.lines.map(draw), ...(s.rings ?? []).map(([x, y, r]) => round(x, y, r, 16))];
    paths.push({ kind: 'line', style: i, path: strokes.flatMap(put) });
    if (s.tip) fill(GREY, put(draw(s.tip)));
  });
  const r = (MEDALLION.from + MEDALLION.outer) * 20;
  return { kind: 'shape', id: 0, bounds: { xmin: -r, xmax: r, ymin: -r, ymax: r }, fills: colors.map((color) => ({ type: 'solid', color })), lines, paths };
}
