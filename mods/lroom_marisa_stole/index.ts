// The mods of lroom_marisa_stole, in the order in which the player applies them.
import type { Mod } from '../../src/mod';
import clean from './clean';
import english from './english';
import hq from './hq';
import wide from './wide';

export const mods: readonly Mod[] = [hq, clean, english, wide];
