// Tools that let the art of Heartful Necromancer go on past the edges where the movie cut it.
import type { DrawPath, PathData, Rect, Shape } from '../../src/format/doc';
import { mapPath, pathBox, subpaths } from '../kit';
import { extendEdge, withBounds } from '../iosys_d3_nekomiko/edges';

/** The sides of a shape: left, right, top, bottom. */
export type Side = 'l' | 'r' | 't' | 'b';

/** How far (twips) a plain ground goes on past its edges: more than the picture needs at every scale. */
const FAR = 12000;

/** Shape `s` with the edges `sides` (letters of `Side`) of its plain grounds moved `out` twips: each point on an edge of
 *  the box of its path moves. The fill stays, so a gradient goes on in its last colour. `paths`: the grounds (default:
 *  all). */
export function open(s: Shape, sides = 'lrtb', paths?: readonly number[], out = FAR): Shape {
  const near = 40;
  return withBounds(s, s.paths.map((p, k) => {
    if (paths && !paths.includes(k)) return p;
    const b = pathBox(p.path);
    return {
      ...p,
      path: mapPath(p.path, (x, y) => [
        sides.includes('l') && x <= b.xmin + near ? x - out : sides.includes('r') && x >= b.xmax - near ? x + out : x,
        sides.includes('t') && y <= b.ymin + near ? y - out : sides.includes('b') && y >= b.ymax - near ? y + out : y,
      ]),
    };
  }));
}

/** Shape `s` with x and y changed for each other. */
function turned(s: Shape): Shape {
  const { xmin, xmax, ymin, ymax } = s.bounds;
  return { ...s, bounds: { xmin: ymin, xmax: ymax, ymin: xmin, ymax: xmax }, paths: s.paths.map((p) => ({ ...p, path: mapPath(p.path, (x, y) => [y, x]) })) };
}

/** Shape `s` that ends in a straight cut at `edge` px on side `side`: its art goes on `by` px past the cut, each line in
 *  its own direction. `pick`: the paths that go on (default: all). */
export function goOn(s: Shape, side: Side, edge: number, by: number, pick?: (k: number) => boolean): Shape {
  const dir = side === 'l' || side === 't' ? -1 : 1, at = Math.round(edge * 20), out = Math.round(by * 20);
  if (side === 'l' || side === 'r') return extendEdge(s, dir, at, out, pick);
  return turned(extendEdge(turned(s), dir, at, out, pick));
}

/** As `goOn`, but straight out: each point past `edge` px moves by `by` px. For a cut across lines that lie nearly along
 *  it, whose own direction leads far to the side. */
export function pushOut(s: Shape, side: Side, edge: number, by: number, pick?: (k: number) => boolean): Shape {
  const dir = side === 'l' || side === 't' ? -1 : 1, at = edge * 20 * dir, out = Math.round(by * 20) * dir, level = side === 't' || side === 'b';
  return withBounds(s, s.paths.map((p, k) => (pick && !pick(k) ? p : {
    ...p, path: mapPath(p.path, (x, y) => (level ? [x, y * dir >= at ? y + out : y] : [x * dir >= at ? x + out : x, y])),
  })));
}

/** Shape `s`, a row (grass, earth, flames) with straight cuts at `x0` and `x1` px: a copy of the row at each side goes
 *  under it. The rows overlap by `lap` px. */
export function rowOn(s: Shape, x0: number, x1: number, lap = 4): Shape {
  const row = lap ? goOn(goOn(s, 'l', x0, lap), 'r', x1, lap) : s, step = Math.round((x1 - x0) * 20);
  return withBounds(row, [-step, step, 0].flatMap((dx) => (dx ? row.paths.map((p) => ({ ...p, path: mapPath(p.path, (x, y) => [x + dx, y]) })) : row.paths)));
}

/** The paths of `s` with only the contours that `keep` accepts, each point moved by `move`. */
export function part(s: Shape, keep: (b: Rect, k: number) => boolean, move: (x: number, y: number) => readonly [number, number]): DrawPath[] {
  return s.paths.flatMap((p, k) => {
    const path: PathData = subpaths(p.path).filter((c) => keep(pathBox(c), k)).flatMap((c) => mapPath(c, (x, y) => {
      const [a, b] = move(x, y);
      return [Math.round(a), Math.round(b)];
    }));
    return path.length ? [{ ...p, path }] : [];
  });
}

/** Shape `s`, a shade in a turned box, `k` times as large about the middle of its box. The gradient stays. */
export function spread(s: Shape, k: number): Shape {
  return withBounds(s, s.paths.map((p) => {
    const b = pathBox(p.path), cx = (b.xmin + b.xmax) / 2, cy = (b.ymin + b.ymax) / 2;
    return { ...p, path: mapPath(p.path, (x, y) => [Math.round(cx + (x - cx) * k), Math.round(cy + (y - cy) * k)]) };
  }));
}

/** The lines of `s` without the upright guides that the artist left past the edges of the stage. */
export function noGuides(s: Shape): Shape {
  return { ...s, paths: s.paths.map((p) => (p.kind !== 'line' ? p : { ...p, path: subpaths(p.path).filter((c) => { const b = pathBox(c); return b.xmax - b.xmin > 60; }).flat() })) };
}

/** Shape `s`, a head whose top ends in a level cut (y up to `edge` px): the cut becomes a curve with the control point
 *  `top` (px). In the outline, which has no line along the cut, the curve closes the gap. */
export function roundTop(s: Shape, edge: number, top: readonly [number, number]): Shape {
  const y0 = edge * 20, control = top.map((v) => Math.round(v * 20)) as [number, number];
  return withBounds(s, s.paths.map((p) => {
    const out: number[] = [];
    let px = 0, py = 0;
    for (let k = 0; k < p.path.length;) {
      const op = p.path[k]!, n = op === 2 ? 5 : 3, x = p.path[k + n - 2]!, y = p.path[k + n - 1]!;
      const cut = y <= y0 && py <= y0 && Math.abs(x - px) > 1200 && (op === 1 || (op === 0 && p.kind === 'line'));
      if (cut) out.push(2, ...control, x, y);
      else out.push(...p.path.slice(k, k + n));
      px = x; py = y; k += n;
    }
    return { ...p, path: out };
  }));
}
