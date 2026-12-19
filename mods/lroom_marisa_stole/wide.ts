// Marisa Stole the Precious Thing in 16:9. The movie draws its whole picture in a 16:9 band of the 4:3 stage
// (480 x 270 px, y 45..315) between two black bars (character 25, root depth 370) and a black frame around the stage
// (character 26, depth 372). The bars cover all art outside the band, so the band is the picture that the authors drew.
// This mod shows the band and nothing more: all art stays as drawn, at its scale, with no added strips.
// From 68 s the lyric line (depth 371) is in the bottom bar. The mod moves it up into the bottom of the picture and
// gives it a black outline.
import type { Filter } from '../../src/format/doc';
import { defineMod, type Box } from '../../src/mod';
import { glow } from '../kit';

/** The 16:9 band of the stage (twips). */
const BAND: Box = { x: 0, y: 900, width: 9600, height: 5400 };
const BARS = 370, FRAME = 372, LYRIC = 371;
/** The lyric line goes up by this distance (twips): its bottom goes from y 349 px to y 307 px. */
const LIFT = 840;
const OUTLINE: Filter[] = [glow([0, 0, 0, 255], 3, 6)];

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'lroom_marisa_stole',
  stage: BAND,
  load: () => (_tick, f) => {
    f.remove({ path: [BARS] });
    f.remove({ path: [FRAME] });
    f.edit({ path: [LYRIC] }, (c) => {
      c.matrix = { ...c.matrix, ty: c.matrix.ty - LIFT };
      c.filters = OUTLINE;
    });
  },
});
