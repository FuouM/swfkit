// The look of the lyric line of Miracle∞Hinacle, and its place. The line is a clip of the root: a dark bar with white
// pen letters on it. The credits have the same letters with a dark rim: the English line has both.
import type { Rgba, Shape } from '../../src/format/doc';
import { HAND } from '../fonts/hand';
import type { SubStyle } from '../sub';

/** The clip of the lyric line (root depth): the bar and the line on it. */
export const LYRIC = 588;
/** The bar under the line (shape id). */
export const BAR = 23;

/** The lines of the movie: shapes of white letters, and one line that is a row of static texts, one for each glyph (character ids). */
export const LINES: readonly number[] = [24, 25, 26, 27, 28, 29, 30, 31, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59];
export const GLYPHS: readonly number[] = Array.from({ length: 16 }, (_, i) => 33 + i);

const WHITE: Rgba = [255, 255, 255, 255];
/** The colour of the rim of the credits. */
const RIM: Rgba = [51, 51, 51, 255];

/** The width of the rim of the lyric line (px). */
const RIM_PX = 1.5;

export const SUB: SubStyle = {
  font: HAND, size: 20.5, width: 452, wordSpace: 0.36, face: WHITE, accent: WHITE, bold: 0.45, edges: [{ px: RIM_PX, paint: RIM }],
};

/** Lyric line `s` of the movie with the rim of the English lines. */
export function rimmed(s: Shape): Shape {
  const rim = {
    width: RIM_PX * 40, color: RIM, startCap: 'round', endCap: 'round', join: 'round', miter: 3,
    noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
  } as const;
  const paths = s.paths.map((p) => ({ kind: 'line' as const, style: s.lines.length, path: p.path }));
  return { ...s, lines: [...s.lines, rim], paths: [...paths, ...s.paths] };
}
