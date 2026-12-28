// The playback of a movie with its mods, as the page and the worker of the Canvas2D renderer (softworker.ts) make it.
import type { SwfDoc } from '../../src/format/doc';
import { modPlayback, type ModPlayer } from '../../src/mod';
import { clipPlayback, type SwfPlayer } from '../../src/play';
import { modsOf } from '../../mods/load';
import type { Clicks, Surprises } from '../../mods/surprise';

export interface Playback {
  player: SwfPlayer;
  /** The player with the mods that are on and the surprises; null: there are none (the player of the movie draws as it is). */
  modded: ModPlayer | null;
  /** The ids of the mods that are on, in the order of the list. */
  mods: string[];
  /** The tick of the first frame to play. */
  offset: number;
  /** The shown box in twips: the stage, or the box of the mods. */
  stage: { x: number; y: number; width: number; height: number };
}

/** The playback of movie `name` with the mods `ids` that it has (none: the movie's own player), with steady lines when
 *  `steady` is true. `loadMods(name)` is done before. A mod with the pen `exact` has them always. The surprises `secrets` come after the mods. */
export function playbackOf(name: string, doc: SwfDoc, ids: readonly string[], secrets: { def: Surprises; clicks: Clicks } | null, steady: boolean): Playback {
  const mods = modsOf(name).mods.filter((d) => ids.includes(d.id));
  if (!mods.length && !secrets) {
    const pb = clipPlayback(doc);
    if (steady) pb.player.pen = 'exact';
    return { player: pb.player, modded: null, mods: [], offset: pb.offset, stage: doc.stage };
  }
  const pb = modPlayback(doc, secrets ? [...mods, secrets.def.mod(secrets.clicks)] : mods);
  if (steady) pb.player.pen = 'exact';
  return { player: pb.player, modded: pb.player, mods: mods.map((d) => d.id), offset: pb.offset, stage: pb.player.box };
}
