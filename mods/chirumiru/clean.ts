// Chirumiru without the lyric line: the texts at root depth 256 (under the picture) and, in the opening, at root
// depth 127 go. It works with the English mod too (whose lines are shapes).
import { defineMod } from '../../src/mod';
import { lyricDepth } from './sub';

export default defineMod({
  id: 'clean',
  title: 'No lyrics',
  movie: 'chirumiru',
  load: (_define, doc) => (tick, f) => {
    const depth = lyricDepth(tick), c = f.at([depth]), kind = c && doc.characters[c.char]?.kind;
    if (kind === 'text' || kind === 'shape') f.remove({ path: [depth] });
  },
});
