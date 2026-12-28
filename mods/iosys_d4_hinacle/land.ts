// Tools for the 16:9 mod of Miracle∞Hinacle: the art of a shot goes on past the sides of the 4:3 picture. The movie
// draws its backgrounds a few px wider than its picture and ends them in an upright edge. The tools work on shapes and on
// morphs (both ends of the morph change in the same way).
import type { DrawPath, MorphShape, PathData, Rect, Shape } from '../../src/format/doc';
import { union } from '../../src/geom';
import { extendEdge } from '../iosys_d3_nekomiko/edges';
import { mapPath, pathBox, subpaths } from '../kit';

export type Art = Shape | MorphShape;
type ArtPath = DrawPath & { end?: PathData };
type Pick = (k: number) => boolean;

/** `a` with the paths `paths` and the box of them. */
function rebuild(a: Art, paths: readonly ArtPath[]): Art {
  const boxOf = (of: (p: ArtPath) => PathData, b: Rect) => paths.reduce((r, p) => (of(p).length ? union(r, pathBox(of(p))) ?? r : r), b);
  if (a.kind === 'shape') return { ...a, paths: paths as DrawPath[], bounds: boxOf((p) => p.path, a.bounds) };
  return {
    ...a, paths: paths as MorphShape['paths'],
    startBounds: boxOf((p) => p.path, a.startBounds), endBounds: boxOf((p) => p.end!, a.endBounds),
  };
}

const change = (p: ArtPath, f: (d: PathData) => PathData): ArtPath => (p.end ? { ...p, path: f(p.path), end: f(p.end) } : { ...p, path: f(p.path) });

/** Art `a` with the points at `edge` twips or more from x 0 moved out by `by`: grounds, bands and lines get longer, and
 *  what is between the edges keeps its form. With `down` the points that far from y 0 move up and down too. */
export function spread(a: Art, edge: number, by: number, opts: { down?: number; pick?: Pick } = {}): Art {
  const { down = Infinity, pick } = opts;
  const out = (v: number, e: number) => (v <= -e ? v - by : v >= e ? v + by : v);
  return rebuild(a, a.paths.map((p, k) => (pick && !pick(k) ? p : change(p, (d) => mapPath(d, (x, y) => [out(x, edge), out(y, down)])))));
}

/** Art `a` with the paths of `pick` going on past `left` and `right` (twips) as in a mirror that stands there: hills, woods and
 *  grass run on without a step. The points past the mirrors go to them. Null: no mirror on that side. */
export function mirror(a: Art, left: number | null, right: number | null, pick: Pick = () => true): Art {
  const min = left ?? -Infinity, max = right ?? Infinity;
  const whole = a.paths.map((p, k) => (pick(k) ? change(p, (d) => mapPath(d, (x, y) => [Math.min(max, Math.max(min, x)), y])) : p));
  // a copy draws just under its path and goes 1 px under it, so no line shows where they meet
  const copies = (p: ArtPath) => [left === null ? null : left + 20, right === null ? null : right - 20].flatMap((at) =>
    (at === null ? [] : [change(p, (d) => mapPath(d, (x, y) => [2 * at - x, y]))]));
  return rebuild(a, whole.flatMap((p, k) => (pick(k) ? [...copies(p), p] : [p])));
}

/** Art `a`, a pattern whose parts repeat across, with a copy of it `period` twips to each side. */
export function repeat(a: Art, period: number): Art {
  return rebuild(a, a.paths.flatMap((p) => [p, ...[-period, period].map((dx) => change(p, (d) => mapPath(d, (x, y) => [x + dx, y])))]));
}

/** Art `a` with each contour moved out by `by` twips, to the side of x 0 on which it is. */
export function part(a: Art, by: number): Art {
  return rebuild(a, a.paths.map((p) => change(p, (d) => subpaths(d).flatMap((c) => {
    const b = pathBox(c), dx = b.xmin + b.xmax < 0 ? -by : by;
    return mapPath(c, (x, y) => [x + dx, y]);
  }))));
}

/** Art `a` that ends in upright cuts at x `left` and `right` (twips), with its lines and colours going on past them by `by` in
 *  their own directions. Null: no cut on that side. */
export function onward(a: Art, left: number | null, right: number | null, by: number, pick?: Pick): Art {
  const go = (s: Shape) => {
    const l = left === null ? s : extendEdge(s, -1, left, by, pick);
    return right === null ? l : extendEdge(l, 1, right, by, pick);
  };
  if (a.kind === 'shape') return go(a);
  // the two ends of a morph, each as a shape
  const end = (of: (p: MorphShape['paths'][number]) => PathData): Shape => go({
    kind: 'shape', id: 0, bounds: a.startBounds, fills: [], lines: [], paths: a.paths.map((p) => ({ kind: p.kind, style: p.style, path: of(p) })),
  });
  const first = end((p) => p.path), last = end((p) => p.end);
  return rebuild(a, a.paths.map((p, k) => ({ ...p, path: first.paths[k]!.path, end: last.paths[k]!.path })));
}
