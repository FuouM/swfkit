// Surprises: hidden parts of a movie that a click shows. Their scripts are ActionScript, which swfkit does not run. A module
// `mods/<movie>/surprises.ts` tells the player where a click counts and what it shows (the list is `SURPRISES` in index.ts).
// The player keeps the ticks of the clicks. What a tick shows is a function of the tick and of these clicks, so a seek, a
// loop and a render of the video show the same picture as playback.
import type { Matrix, Rect, SwfDoc } from '../src/format/doc';
import { box, mul, union } from '../src/geom';
import type { Mod } from '../src/mod';
import { SwfPlayer, type Instance } from '../src/play';

/** The ticks of the clicks by the key of their target, ascending. */
export type Clicks = ReadonlyMap<string, readonly number[]>;

/** A box (or the oval in it) in the twips of an object; `matrix`: these twips to root twips. */
export interface Area { matrix: Matrix; box: Rect; oval?: boolean }

/** A place that takes clicks on a tick. */
export interface Target {
  /** The name of the target in `Clicks`. */
  key: string;
  /** The surprise it belongs to. A surprise is found when none of its targets is left, or with one click on a target with `again`. */
  surprise: string;
  /** Where a click counts. */
  hit: Area;
  /** Where the surprise shows (the highlight). Default: `hit`. */
  mark?: Area;
  /** It takes more clicks after the first. */
  again?: boolean;
  /** The sound character that a click plays. */
  sound?: number;
}

export interface Surprise {
  id: string;
  title: string;
  /** The ticks on which a click counts, both inclusive. */
  from: number;
  to: number;
}

export interface Surprises {
  /** In the order of the movie. */
  readonly list: readonly Surprise[];
  /** What the player tells when all are found. */
  readonly reward: string;
  /** The targets of the display list `root` (with all mods, the one of `mod` too). */
  targets(doc: SwfDoc, root: Instance): Target[];
  /** The edits that show what the clicks did. It is the last mod of the playback. It reads `clicks` on each tick. */
  mod(clicks: Clicks): Mod;
}

/** The ticks since the last click of `key` at tick `tick` or before it, or -1. */
export function since(clicks: Clicks, key: string, tick: number): number {
  const at = clicks.get(key)?.findLast((t) => t <= tick);
  return at === undefined ? -1 : tick - at;
}

/** The clicks after one more click on `target` at `tick`. A target without `again` keeps one click: the new one. */
export function click(clicks: Map<string, readonly number[]>, target: Target, tick: number) {
  const old = target.again ? clicks.get(target.key) ?? [] : [];
  clicks.set(target.key, [...old, tick].sort((a, b) => a - b));
}

/** The surprises that are found when `target` had its click and `left` are the targets of the tick now. */
export const isFound = (target: Target, left: readonly Target[]) => !!target.again || !left.some((t) => t.surprise === target.surprise);

/** Sprite `id` as it plays by itself: `at(k)` gives its children `k` ticks after it starts. `from`: the frame it starts at (0-based).
 *  Its script on the frame before does not run, so a clip that waits there for a click (`stop`) goes on. The objects are shared:
 *  do not change them. */
export function clip(doc: SwfDoc, id: number, from = 0): (k: number) => Map<number, Instance> {
  const scripts = { ...doc.scripts, [id]: (doc.scripts[id] ?? []).filter((s) => s.frame >= from) };
  const player = new SwfPlayer({ ...doc, scripts }, 0, 0, id);
  const made: Map<number, Instance>[] = [];
  // a copy: the player changes its objects from tick to tick
  return (k) => (made[k] ??= structuredClone(player.at(from + k).children));
}

/** The matrix (to root twips) and the object at the depths `path` of `root`, or null. */
export function follow(root: Instance, path: readonly number[]): Area['matrix'] | null {
  let n: Instance | undefined = root, m: Matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  for (const d of path) {
    n = n.children.get(d);
    if (!n) return null;
    m = mul(m, n.matrix);
  }
  return m;
}

/** The box of the hit area of button `id` in its own twips. */
export function hitBox(doc: SwfDoc, id: number): Rect {
  const b = doc.characters[id];
  let r: Rect | null = null;
  for (const rec of b?.kind === 'button' ? b.records : []) {
    const c = doc.characters[rec.char];
    if (rec.states.includes('hit') && c?.kind === 'shape') r = union(r, box(rec.matrix, c.bounds));
  }
  if (!r) throw new Error(`surprises: character ${id} is not a button with a hit shape`);
  return r;
}
