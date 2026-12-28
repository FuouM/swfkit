// The mods of lroom_overdrive, in the order in which the player applies them.
import type { Mod } from '../../src/mod';
import english from './english';
import hq from './hq';
import wide from './wide';

export const mods: readonly Mod[] = [hq, english, wide];
