// Ultimate Yakiniku Restaurant without the lyric line. The movie has a switch for it at the top right ("Lyric on" and
// "Lyric off"), which its scripts work, and swfkit runs no scripts. The mod does what the switch does: the lyric line
// goes, and the switch shows "Lyric off". The button "Re" of the end card is at the depth of the line, and stays.
import { defineMod } from '../../src/mod';
import { LINES, LYRIC, LYRIC_ON } from './sub';

export default defineMod({
  id: 'clean',
  title: 'No lyrics',
  movie: 'iosys_toho11_kyuukyokuyakinikurestaurant',
  load: () => {
    const lines = new Set(LINES);
    return (_tick, f) => {
      f.remove({ path: [LYRIC], char: lines });
      f.remove({ path: LYRIC_ON });
    };
  },
});
