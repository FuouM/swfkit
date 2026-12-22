// The look of the lyric line of chirumiru, in English and in Japanese: white ice with the blue edge of the big words of
// the movie (元気, 完成) and the dark rim that its figures have.
import type { Rgba } from '../../src/format/doc';
import { POP } from '../fonts/pop';
import type { Edge, Paint } from '../letter';
import type { SubStyle } from '../sub';

/** The Japanese lyric lines, by character id: static texts under the picture (`lyricDepth`). */
export const LYRICS: readonly number[] = [
  15, 25, 192, 202, 224, 233, 284, 324, 374, 396, 420, 445, 464, 477, 498, 505, 518, 537, 561, 662, 686, 713, 733, 760, 763,
];
/** The root depth of the lyric line on tick `tick`: 127 in the opening. There it is the Japanese text or a shape of a mod. */
export const lyricDepth = (tick: number): number => (tick <= 224 ? 127 : 256);

const RIM: Rgba = [24, 28, 66, 255], BLUE: Rgba = [70, 88, 170, 255];
const SUB_EDGES: readonly Edge[] = [{ px: 3.9, paint: RIM, dy: 0.8 }, { px: 3, paint: BLUE }];
const SUB_FACE: Paint = { stops: [[0, [255, 255, 255, 255]], [0.45, [255, 255, 255, 255]], [1, [196, 226, 255, 255]]] };

export const SUB: SubStyle = {
  font: POP, size: 21, width: 476, wordSpace: 0.42, face: SUB_FACE, accent: [140, 232, 255, 255], edges: SUB_EDGES,
};
