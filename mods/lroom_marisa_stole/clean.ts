// Marisa Stole the Precious Thing without the lyric lines: the line under the picture (from 68 s) and the captions over
// the shot of the straw doll (6..11 s) go. Words that are part of the picture stay: the count, the speech bubbles, the
// big words. The mod names the captions by the characters of the movie, so it applies before the English mod, which
// puts its own shapes in their place.
import { defineMod } from '../../src/mod';
import { DOLL_CAPTIONS, LYRIC } from './sub';

const CAPTIONS: ReadonlySet<number> = new Set(DOLL_CAPTIONS);

export default defineMod({
  id: 'clean',
  title: 'No lyrics',
  movie: 'lroom_marisa_stole',
  load: () => (_tick, f) => {
    f.remove({ path: [LYRIC] });
    f.remove({ char: CAPTIONS });
  },
});
