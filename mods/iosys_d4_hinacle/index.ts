// The mods of iosys_d4_hinacle, in the order in which the player applies them.
import type { Mod } from '../../src/mod';
import clean from './clean';
import english from './english';
import hq from './hq';
import smooth from './smooth';
import surprises from './surprises';
import wide from './wide';

export const mods: readonly Mod[] = [hq, english, clean, smooth, wide];
export { surprises };
