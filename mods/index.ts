// The mods of the web player by movie folder name. The player applies the checked mods in the order of the list of the
// movie (`mods/<movie>/index.ts`). A page that shows one movie loads only its mods: `load.ts`.
import type { Mod } from '../src/mod';
import * as chirumiru from './chirumiru';
import * as necromancer from './iosys_d3_necromancer';
import * as nekomiko from './iosys_d3_nekomiko';
import * as hinacle from './iosys_d4_hinacle';
import * as kyuukyokuyakinikurestaurant from './iosys_toho11_kyuukyokuyakinikurestaurant';
import * as usatei from './iosys_toho5_usatei';
import * as sansuukyoushitsu from './iosys_toho9_sansuukyoushitsu';
import * as marisaStole from './lroom_marisa_stole';
import * as overdrive from './lroom_overdrive';
import type { Surprises } from './surprise';

export const MODS: Readonly<Record<string, readonly Mod[]>> = {
  chirumiru: chirumiru.mods,
  iosys_d3_nekomiko: nekomiko.mods,
  iosys_d4_hinacle: hinacle.mods,
  iosys_d3_necromancer: necromancer.mods,
  iosys_toho5_usatei: usatei.mods,
  iosys_toho9_sansuukyoushitsu: sansuukyoushitsu.mods,
  iosys_toho11_kyuukyokuyakinikurestaurant: kyuukyokuyakinikurestaurant.mods,
  lroom_marisa_stole: marisaStole.mods,
  lroom_overdrive: overdrive.mods,
};

/** The surprises of a movie by its folder name: hidden parts that a click shows. */
export const SURPRISES: Readonly<Record<string, Surprises>> = {
  iosys_d4_hinacle: hinacle.surprises,
};
