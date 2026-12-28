// Cirno's Perfect Math Class without the lyric line. The movie has a switch for it at the top right ("Lyric on" and
// "Lyric off"), which its scripts work, and swfkit runs no scripts. The mod does what the switch does: the lyric line
// goes, and the switch shows "Lyric off". It works with the English mod too, whose lines are at the same depth.
import { defineMod } from '../../src/mod';
import { LYRIC, LYRIC_ON } from './fit';

export default defineMod({
  id: 'clean',
  title: 'No lyrics',
  movie: 'iosys_toho9_sansuukyoushitsu',
  load: () => (_tick, f) => {
    f.remove({ path: [LYRIC] });
    f.remove({ path: LYRIC_ON });
  },
});
