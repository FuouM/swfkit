// The mods of one movie, loaded when the movie opens. The mods of all movies are large (their fonts and drawings), and a
// page needs those of one movie. index.ts has all of them at once, for tools and tests.
import type { Mod } from '../src/mod';
import type { Surprises } from './surprise';

/** The mods of a movie in the order in which they apply, and its surprises. */
export interface MovieMods { mods: readonly Mod[]; surprises?: Surprises }

const LOAD: Readonly<Record<string, () => Promise<MovieMods>>> = {
  chirumiru: () => import('./chirumiru'),
  iosys_d3_nekomiko: () => import('./iosys_d3_nekomiko'),
  iosys_d4_hinacle: () => import('./iosys_d4_hinacle'),
  iosys_d3_necromancer: () => import('./iosys_d3_necromancer'),
  iosys_toho5_usatei: () => import('./iosys_toho5_usatei'),
  iosys_toho9_sansuukyoushitsu: () => import('./iosys_toho9_sansuukyoushitsu'),
  iosys_toho11_kyuukyokuyakinikurestaurant: () => import('./iosys_toho11_kyuukyokuyakinikurestaurant'),
  lroom_marisa_stole: () => import('./lroom_marisa_stole'),
  lroom_overdrive: () => import('./lroom_overdrive'),
};

const NONE: MovieMods = { mods: [] };
const loaded = new Map<string, MovieMods>();

/** Loads the mods of movie `name` (its folder name). `modsOf` has them after that. */
export async function loadMods(name: string): Promise<MovieMods> {
  let m = loaded.get(name);
  if (!m) loaded.set(name, (m = (await LOAD[name]?.()) ?? NONE));
  return m;
}

/** The mods of movie `name`; none before `loadMods(name)` is done. */
export function modsOf(name: string): MovieMods {
  return loaded.get(name) ?? NONE;
}
