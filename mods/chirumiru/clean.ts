// Chirumiru without the lyric line: the texts at root depth 256 (under the picture) and, in the opening, at root
// depth 127 go. It works with the English mod too (it removes any static text there).
import { defineMod } from '../../src/mod';

/** The depth of the lyric line on the root timeline. */
const LYRIC = 256;
/** The depth of the lyric line in the opening, up to tick `OPENING_END`. */
const OPENING = 127;
const OPENING_END = 224;

export default defineMod({
  id: 'clean',
  title: 'No lyrics',
  movie: 'chirumiru',
  load: (_define, doc) => (tick, f) => {
    const depth = tick <= OPENING_END ? OPENING : LYRIC;
    const c = f.at([depth]);
    if (c && doc.characters[c.char]?.kind === 'text') f.remove({ path: [depth] });
  },
});
