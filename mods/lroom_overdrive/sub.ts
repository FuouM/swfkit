// The look of the lyric line of Overdrive (ears, ears, ears), in English and in Japanese: white round letters with the
// pink edge of the "bunny ears" that the movie shows in its picture right after.
import type { Rgba } from '../../src/format/doc';
import { CUTE } from '../fonts/cute';
import type { Edge } from '../letter';
import type { SubStyle } from '../sub';

/** The Japanese line, a static text (root depth 21, ticks 1604..1678). */
export const LYRIC = 177;

const PINK: Rgba = [255, 102, 102, 255], DARK: Rgba = [83, 80, 90, 255];
const SUB_FACE: Rgba = [255, 255, 255, 255];
const SUB_EDGES: readonly Edge[] = [{ px: 4, paint: DARK, dy: 0.6 }, { px: 3, paint: PINK }];

export const SUB: SubStyle = {
  font: CUTE, size: 23, width: 450, bold: 0.7, wordSpace: 0.5, face: SUB_FACE, accent: [255, 236, 160, 255], edges: SUB_EDGES,
};
