// Miracle∞Hinacle without the texture of paper: a bitmap that lies over the whole picture in the blend mode darken. It goes,
// so white and light colours are flat.
import { defineMod } from '../../src/mod';

/** The root depth of the texture. */
const PAPER = 481;

export default defineMod({
  id: 'smooth',
  title: 'No paper texture',
  movie: 'iosys_d4_hinacle',
  load: () => (_tick, f) => f.remove({ path: [PAPER] }),
});
