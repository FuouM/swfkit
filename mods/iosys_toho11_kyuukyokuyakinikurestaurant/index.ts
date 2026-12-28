// The mods of iosys_toho11_kyuukyokuyakinikurestaurant, in the order in which the player applies them.
import type { Mod } from '../../src/mod';
import clean from './clean';
import english from './english';
import wide from './wide';

export const mods: readonly Mod[] = [english, clean, wide];
