// The mods of the web player by movie folder name. The player applies the checked mods in the order of this list.
import type { Mod } from '../src/mod';
import clean from './chirumiru/clean';
import english from './chirumiru/english';
import hq from './chirumiru/hq';
import wide from './chirumiru/wide';
import nekomikoEnglish from './iosys_d3_nekomiko/english';
import nekomikoWide from './iosys_d3_nekomiko/wide';
import usateiEnglish from './iosys_toho5_usatei/english';
import usateiHq from './iosys_toho5_usatei/hq';
import marisaClean from './lroom_marisa_stole/clean';
import marisaEnglish from './lroom_marisa_stole/english';
import marisaHq from './lroom_marisa_stole/hq';
import sansuuClean from './iosys_toho9_sansuukyoushitsu/clean';
import sansuuEnglish from './iosys_toho9_sansuukyoushitsu/english';
import sansuuWide from './iosys_toho9_sansuukyoushitsu/wide';
import marisaWide from './lroom_marisa_stole/wide';
import overdriveEnglish from './lroom_overdrive/english';
import overdriveHq from './lroom_overdrive/hq';
import overdriveWide from './lroom_overdrive/wide';

export const MODS: Readonly<Record<string, readonly Mod[]>> = {
  chirumiru: [english, hq, clean, wide],
  iosys_d3_nekomiko: [nekomikoEnglish, nekomikoWide],
  iosys_toho5_usatei: [usateiHq, usateiEnglish],
  iosys_toho9_sansuukyoushitsu: [sansuuEnglish, sansuuClean, sansuuWide],
  lroom_marisa_stole: [marisaHq, marisaClean, marisaEnglish, marisaWide],
  lroom_overdrive: [overdriveHq, overdriveEnglish, overdriveWide],
};
