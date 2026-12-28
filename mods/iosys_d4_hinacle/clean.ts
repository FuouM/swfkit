// Miracle∞Hinacle without the lyric line: the clip with the line and its bar goes. It works with the English mod too,
// whose lines are in the same clip. The credits, the logo and the signs stay.
import { defineMod } from '../../src/mod';
import { LYRIC } from './sub';

export default defineMod({
  id: 'clean',
  title: 'No lyrics',
  movie: 'iosys_d4_hinacle',
  load: () => (_tick, f) => f.remove({ path: [LYRIC] }),
});
