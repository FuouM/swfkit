// The lyric line of Heartful Necromancer, in English and in Japanese: the white handwriting of the movie with the deep
// red of its title and the ink of its figures as edges. The slow verse (52..59 s) has thin brush letters in the movie:
// there the English line is a mincho. The lines of the movie are shapes at root depth 74, not texts.
import type { DrawPath, LineStyle, Rgba, Shape } from '../../src/format/doc';
import { HAND } from '../fonts/hand';
import { MINCHO } from '../fonts/mincho';
import { mapPath } from '../kit';
import type { Edge } from '../letter';
import type { SubStyle } from '../sub';

/** The root depth of the lyric line. The "Replay" button at the end is at this depth too. */
export const LYRIC = 74;
/** The lyric lines, by character id, in their order. */
export const LYRICS = [
  68, 82, 95, 106, 134, 150, 161, 172, 235, 250, 256, 269, 281, 288, 291, 305, 320, 344, 389, 407, 420, 422, 435, 446, 457, 466,
] as const;
/** The lines of the slow verse. */
export const SLOW: ReadonlySet<number> = new Set([269, 281, 288, 291]);

/** The ink of the figures. */
export const INK: Rgba = [24, 22, 41, 255];
/** The red of the title. */
export const RED: Rgba = [170, 0, 0, 255];
export const WHITE: Rgba = [255, 255, 255, 255];
const EDGES: readonly Edge[] = [{ px: 3.3, paint: INK, dy: 0.5 }, { px: 2.1, paint: RED }];

export const SUB: SubStyle = {
  font: HAND, size: 23, width: 476, wordSpace: 0.4, bold: 0.55, face: WHITE, accent: [255, 247, 142, 255], edges: EDGES,
};
export const SUB_SLOW: SubStyle = { ...SUB, font: MINCHO, size: 20, bold: 0, tracking: 0.6, wordSpace: 0.36 };

/** A round pen `px` wide to each side. */
const pen = (px: number, color: Rgba): LineStyle => ({
  width: Math.round(px * 40), color, startCap: 'round', endCap: 'round', join: 'round', miter: 3,
  noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
});

/** The Japanese line `s` (a shape of one solid fill) in the face and the edges of the English ones. The strokes grow by
 *  `bold` px. */
export function relookShape(s: Shape, bold = 0.3): Shape {
  const shape: Shape = { ...s, fills: [], lines: [], paths: [] };
  const layer = (px: number, color: Rgba, dy: number) => {
    const style = shape.lines.length, d = Math.round(dy * 20);
    shape.lines.push(pen(px, color));
    shape.fills.push({ type: 'solid', color });
    for (const p of s.paths) {
      const path = d ? mapPath(p.path, (x, y) => [x, y + d]) : p.path;
      shape.paths.push({ kind: 'line', style, path }, { kind: 'fill', style, path } satisfies DrawPath);
    }
  };
  for (const e of EDGES) layer(e.px, e.paint as Rgba, e.dy ?? 0);
  layer(bold, WHITE, 0);
  const pad = 80, b = s.bounds;
  shape.bounds = { xmin: b.xmin - pad, xmax: b.xmax + pad, ymin: b.ymin - pad, ymax: b.ymax + pad };
  return shape;
}
