// The mods of iosys_toho9_sansuukyoushitsu, in the order in which the player applies them.
import type { Mod } from '../../src/mod';
import clean from './clean';
import english from './english';
import wide from './wide';

export const mods: readonly Mod[] = [english, clean, wide];
