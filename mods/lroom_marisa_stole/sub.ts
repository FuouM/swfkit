// The look of the lyric line of Marisa Stole the Precious Thing, in English and in Japanese: the white letters with a
// pink edge of the title card, in the slate line that the movie draws its figures with.
import type { Rgba } from '../../src/format/doc';
import { POP } from '../fonts/pop';
import type { Edge } from '../letter';
import type { SubStyle } from '../sub';

/** The lyric line (root depth). */
export const LYRIC = 371;
/** The lyric captions over the shot of the straw doll, by character id: shapes of the root. */
export const DOLL_CAPTIONS: readonly number[] = [60, 63, 67, 68];
/** The lines of the movie, by character id: static texts at root depth `LYRIC`. */
export const LYRICS: readonly number[] = [378, 457, 514, 573, 610, 648, 674, 738, 745, 755];

const SLATE: Rgba = [89, 85, 110, 255], PINK: Rgba = [240, 84, 138, 255];
const SUB_FACE: Rgba = [255, 255, 255, 255];
const SUB_EDGES: readonly Edge[] = [{ px: 3.6, paint: SLATE, dy: 0.6 }, { px: 2.4, paint: PINK }];

export const SUB: SubStyle = {
  font: POP, size: 19, width: 452, wordSpace: 0.42, face: SUB_FACE, accent: [255, 240, 150, 255], edges: SUB_EDGES,
};
