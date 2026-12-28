// Heartful Necromancer without the lyric line: the shapes of the line go. The "Replay" button at the end is at the same
// depth and stays, as do the words that belong to the picture (credits, title, STEP signs, notes). The mod names the
// lines by the characters of the movie, so it applies before the other mods.
import { defineMod } from '../../src/mod';
import { LYRIC, LYRICS } from './sub';

const LINES: ReadonlySet<number> = new Set(LYRICS);

export default defineMod({
  id: 'clean',
  title: 'No lyrics',
  movie: 'iosys_d3_necromancer',
  load: () => (_tick, f) => f.remove({ path: [LYRIC], char: LINES }),
});
