// The lyric line of Ultimate Yakiniku Restaurant: the thin red hand letters of the movie with their thick white edge.
// A thin dark rim holds the white edge together on the bright rooms of the 16:9 picture; on the dark bar of the
// movie it does not show.
import type { Rgba, Shape } from '../../src/format/doc';
import type { Edge } from '../letter';
import { HAND } from '../fonts/hand';
import type { SubStyle } from '../sub';

/** The lyric line (root depth) and the switch at the top right that turns it on and off. The switch has its button
 *  "Lyric on" at depth 5, which covers "Lyric off". */
export const LYRIC = 176, SWITCH = 192, LYRIC_ON: readonly number[] = [SWITCH, 5];

/** The lyric lines of the movie (shape ids). */
export const LINES: readonly number[] = [
  61, 87, 102, 119, 160, 166, 176, 218, 293, 367, 401, 510, 535, 546, 598, 628, 685, 736, 823, 873, 952, 1026, 1047, 1093,
  1140, 1223, 1284, 1410, 1465, 1503, 1556, 1564, 1589,
];

export const RED: Rgba = [222, 40, 9, 255], WHITE: Rgba = [255, 255, 255, 255];
const RIM: Rgba = [58, 20, 10, 255];
/** The white edge and the dark rim outside it (px). */
const EDGE = 3, RIM_WIDTH = 0.9;

/** The letters of the movie are a little uneven, as written by hand. */
export const uneven = (i: number): { turn: number; dy: number } => ({ turn: [-2, 1.5, 0, 2, -1.5, 1][i % 6]!, dy: [0, -0.35, 0.3, 0, 0.35, -0.3, 0.15][i % 7]! });

export const EDGES: readonly Edge[] = [{ px: EDGE, paint: WHITE }];

/** The style of the English line. */
export const LYRIC_STYLE: SubStyle = {
  font: HAND, size: 17.5, width: 466, face: RED, accent: RED, bold: 0.2, wordSpace: 0.56, tracking: 0.6, each: uneven,
  edges: [{ px: EDGE + RIM_WIDTH, paint: RIM }, ...EDGES],
};

/** The Japanese line `s` (a white and a red path) with the dark rim of the English one. */
export function rimmed(s: Shape): Shape {
  const white = s.paths[0]!, pad = Math.ceil(RIM_WIDTH * 20);
  return {
    ...s,
    bounds: { xmin: s.bounds.xmin - pad, xmax: s.bounds.xmax + pad, ymin: s.bounds.ymin - pad, ymax: s.bounds.ymax + pad },
    lines: [...s.lines, {
      width: 2 * pad, color: RIM, startCap: 'round', endCap: 'round', join: 'round', miter: 3,
      noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
    }],
    paths: [{ kind: 'line', style: s.lines.length, path: white.path }, ...s.paths],
  };
}
