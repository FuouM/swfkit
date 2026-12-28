// Art for the sides of the 16:9 picture of Ultimate Yakiniku Restaurant. The backgrounds of the movie end a few px
// outside its 4:3 stage. All that the sides need comes from the art of the movie itself.
import type { Matrix, PathData, Shape, SwfDoc } from '../../src/format/doc';
import { mul } from '../../src/geom';
import { object, type ModFrame, type Replace } from '../../src/mod';
import { clipPlayback, type Instance } from '../../src/play';
import { mapPath, mapShape, pathBox, shapeOf, subpaths } from '../kit';
import { joinShapes } from '../letter';

/** A side of a background: its end moves `by` px out. `edge`: the points up to so many px from the outermost point are
 *  the end; or, for an end that is not upright, its line from the top down ([x, y] in px): the points up to 1.5 px from
 *  it, and those outside it, are the end. `level`: its points go straight out (a room from the front). */
interface Side { by: number; edge: number | readonly (readonly [number, number])[]; level?: true }

/** The x of the line `points` at height `y` (px). */
function lineAt(points: readonly (readonly [number, number])[], y: number): number {
  const i = Math.max(1, Math.min(points.length - 1, points.findIndex((p) => p[1] >= y)));
  const [x0, y0] = points[i - 1]!, [x1, y1] = points[i]!;
  return x0 + Math.max(0, Math.min(1, (y - y0) / (y1 - y0))) * (x1 - x0);
}

/** The commands of a closed contour as points: the end point of each and the control point of the curve to it. */
interface Node { x: number; y: number; cx?: number; cy?: number }

/** Shape `s` with its left and right end moved out. A rail, a floor or a table goes on in its own direction: a point of
 *  the end goes out along the straight line that comes to it from inside. The art inside does not change. */
export function goOn(s: Shape, left: Side, right: Side): Shape {
  const { xmin, xmax } = s.bounds;
  /** Is a point of the end `side` (-1 left, 1 right)? */
  const isEnd = (x: number, y: number, side: -1 | 1): boolean => {
    const { edge } = side < 0 ? left : right;
    if (typeof edge === 'number') return side < 0 ? x <= xmin + edge * 20 : x >= xmax - edge * 20;
    return side * (x - lineAt(edge, y / 20) * 20) >= -30;
  };
  const sideOf = (n: Node): -1 | 0 | 1 => (left.by > 0 && isEnd(n.x, n.y, -1) ? -1 : right.by > 0 && isEnd(n.x, n.y, 1) ? 1 : 0);
  const move = (c: PathData): PathData => {
    const nodes: Node[] = [];
    for (let k = 0; k < c.length;) {
      if (c[k] === 2) { nodes.push({ cx: c[k + 1]!, cy: c[k + 2]!, x: c[k + 3]!, y: c[k + 4]! }); k += 5; } else { nodes.push({ x: c[k + 1]!, y: c[k + 2]! }); k += 3; }
    }
    const n = nodes.length;
    // the last point of a closed contour is its first one
    const closed = n > 1 && nodes[0]!.x === nodes[n - 1]!.x && nodes[0]!.y === nodes[n - 1]!.y, m = closed ? n - 1 : n;
    const at = (i: number) => nodes[((i % m) + m) % m]!;
    const moved = nodes.map((p, i) => {
      const side = sideOf(p);
      if (!side) return p;
      const dx = side * (side < 0 ? left.by : right.by) * 20;
      // the straight neighbour inside, on the side where the contour comes to this point from the picture
      let slope = 0;
      for (const step of (side < 0 ? left : right).level ? [] : [-1, 1]) {
        const q = at(i + step), curve = step < 0 ? at(i) : q;
        const from = curve.cx !== undefined ? { x: curve.cx, y: curve.cy! } : q;
        const run = p.x - from.x;
        if (sideOf(q) !== side && side * run > 40) slope = (p.y - from.y) / run;
      }
      return { ...p, x: p.x + dx, y: Math.round(p.y + Math.max(-0.8, Math.min(0.8, slope)) * dx) };
    });
    return moved.flatMap((p, i) => {
      if (i === 0) return [0, p.x, p.y];
      if (p.cx === undefined) return [1, p.x, p.y];
      // a curve at the end goes out as a whole
      const side = sideOf(nodes[i]!), both = side !== 0 && side === sideOf(nodes[i - 1]!);
      const dx = both ? moved[i]!.x - nodes[i]!.x : 0, dy = both ? moved[i]!.y - nodes[i]!.y : 0;
      return [2, p.cx + dx, p.cy! + dy, p.x, p.y];
    });
  };
  const paths = s.paths.map((p) => ({ ...p, path: subpaths(p.path).flatMap(move) }));
  const all = paths.map((p) => pathBox(p.path));
  return {
    ...s, paths,
    bounds: {
      xmin: Math.min(...all.map((b) => b.xmin)), xmax: Math.max(...all.map((b) => b.xmax)),
      ymin: Math.min(...all.map((b) => b.ymin)), ymax: Math.max(...all.map((b) => b.ymax)),
    },
  };
}

/** Shape `s` stretched so that its ends go out by `left` and `right` px: little in the middle, more at the ends. */
export function spread(s: Shape, left: number, right: number): Shape {
  const { xmin, xmax } = s.bounds, c = (xmin + xmax) / 2, h = (xmax - xmin) / 2;
  return mapShape(s, (x, y) => { const u = (x - c) / h; return [x + u * Math.abs(u) * (u < 0 ? left : right) * 20, y]; });
}

/** Pattern `s` with a copy of the paths `rows` `step` px to each side (a whole number of periods). The other paths are
 *  its ground, which goes out as far. */
export function repeat(s: Shape, step: number, rows: ReadonlySet<number>): Shape {
  const d = step * 20, shift = (p: PathData, dx: number) => mapPath(p, (x, y) => [x + dx, y]);
  const out: Shape['paths'] = [];
  s.paths.forEach((p, k) => {
    if (rows.has(k)) for (const dx of [-d, d]) out.push({ ...p, path: shift(p.path, dx) });
    if (rows.has(k)) { out.push(p); return; }
    const b = pathBox(p.path), c = (b.xmin + b.xmax) / 2;
    out.push({ ...p, path: mapPath(p.path, (x, y) => [x < c ? x - d : x + d, y]) });
  });
  return { ...s, paths: out, bounds: { ...s.bounds, xmin: s.bounds.xmin - d, xmax: s.bounds.xmax + d } };
}

const both = (by: number, edge: number): [Side, Side] => [{ by, edge }, { by, edge }];
/** A plain table: its ends lean. */
const TABLE = (by: number): [Side, Side] => [{ by, edge: 5 }, { by, edge: 12.5 }];

const KITCHEN: [Side, Side] = [
  { by: 42, edge: [[12.5, 0], [11, 100], [5, 243], [4, 319], [0.5, 322], [0.5, 400]] },
  { by: 34, edge: [[504, 0], [504, 46], [502, 70], [502.4, 212], [504.1, 256], [506.2, 301], [507.4, 332], [506.3, 343], [506.3, 377], [500, 385], [500, 400]] },
];

/** The backgrounds that go on at their ends (shape ids). */
const ENDS: Readonly<Record<number, [Side, Side]>> = {
  // the restaurant at the door
  49: [{ by: 27, edge: 1.6 }, { by: 27, edge: [[89.7, -200], [89.3, -157], [86.7, -104], [86.3, 78]] }],
  // night, sky and the dark red behind the fretwork
  116: both(34, 1), 223: both(36, 1), 1521: both(36, 1), 980: both(50, 1),
  // the rooms
  225: both(34, 3), 281: [{ by: 20, edge: 2.6 }, { by: 20, edge: 4 }], 292: [{ by: 20, edge: 4.6 }, { by: 20, edge: 5.1 }],
  350: both(32, 5), 473: both(14, 5.6), 488: both(14, 5.6), 532: both(10, 3.5), 1474: [{ by: 0, edge: 0 }, { by: 22, edge: 8.3 }],
  761: [{ by: 28, edge: [[36.5, 0], [36.5, 300]], level: true }, { by: 24, edge: [[365, 0], [365, 300]], level: true }],
  // the floor behind Komachi
  1619: [{ by: 20, edge: [[-192, 0], [-192, 400]], level: true }, { by: 36, edge: [[365, 0], [365, 400]], level: true }],
  // the kitchen: its left end leans, and the counter in front goes further to the left
  545: KITCHEN, 597: KITCHEN, 629: KITCHEN, 688: KITCHEN, 637: KITCHEN, 689: KITCHEN,
  // the tables
  352: TABLE(24), 384: TABLE(24), 509: TABLE(20), 951: TABLE(14), 1025: TABLE(14), 1061: TABLE(20), 1436: TABLE(8),
  // the lining of the sleeve of Suwako in her close-up
  732: [{ by: 24, edge: 5.6 }, { by: 0, edge: 0 }],
  // the hills at night
  399: both(66, 5.5), 1167: both(66, 5.5),
};

/** Detailed backgrounds: a stretched copy of the art lies under the longer one, so where two lines of the end part, the
 *  gap shows the art and not the empty stage. */
const DETAILED: ReadonlySet<number> = new Set([49, 225, 545, 597, 629, 688, 637, 689]);

/** The fists that Suwako and Kanako hold out in their close-ups end in a straight line, which was outside the stage: the
 *  shape, the line (from the top down, px) and how far its middle goes out, so the back of the hand is round. */
const FISTS: readonly { id: number; line: readonly [readonly [number, number], readonly [number, number]]; by: number }[] = [
  { id: 735, line: [[-8.5, -18], [-11, 21]], by: -3.2 },
  { id: 749, line: [[15.8, -21], [13.6, 22]], by: 3.2 },
];

/** Shape `s` with the straight side along `line` bent out by `by` px in its middle (< 0: to the left). The parts up to
 *  6 px inside it move less and less. */
export function bend(s: Shape, line: (typeof FISTS)[number]['line'], by: number): Shape {
  const [[, top], [, bottom]] = line;
  const paths = s.paths.map((p) => ({ ...p, path: split(p.path, 60) }));
  return mapShape({ ...s, paths }, (x, y) => {
    const v = (2 * (y / 20 - top)) / (bottom - top) - 1, inside = Math.max(0, Math.sign(-by) * (x / 20 - lineAt(line, y / 20)));
    const part = Math.max(0, 1 - v * v) * Math.max(0, 1 - inside / 6);
    return [x + by * 20 * part, y];
  });
}

/** Path `p` with its straight lines cut into parts of at most `step` twips. */
function split(p: PathData, step: number): PathData {
  const out: PathData = [];
  let x = 0, y = 0;
  for (let k = 0; k < p.length;) {
    if (p[k] === 2) { out.push(...p.slice(k, k + 5)); x = p[k + 3]!; y = p[k + 4]!; k += 5; continue; }
    const nx = p[k + 1]!, ny = p[k + 2]!, n = p[k] === 1 ? Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / step)) : 1;
    for (let i = 1; i <= n; i++) out.push(p[k]!, i === n ? nx : Math.round(x + ((nx - x) * i) / n), i === n ? ny : Math.round(y + ((ny - y) * i) / n));
    x = nx; y = ny; k += 3;
  }
  return out;
}

/** The lintel over the curtain (shape id): its beam leans, so at the longer left end its top corner is in the picture.
 *  The points at the top of the shape go up this far (px). */
const LINTEL = 292, LINTEL_UP = 14;

/** The cloths and tiles under the plates (shape ids). The waves have no steady period: they stretch. The others get
 *  copies one row to each side: the step (px), and the paths with the pattern. */
const WAVES = 214;
const TILES: ReadonlyMap<number, readonly [number, ReadonlySet<number>]> = new Map([[219, [3 * 108.1, new Set([1])]], [221, [2 * 61.6, new Set([0, 1])]]]);

/** Puts the longer backgrounds in place of those of the movie. A mod before this one can have changed them: `doc` has
 *  its shapes. */
export function backgrounds(doc: SwfDoc, replace: Replace): void {
  for (const [key, [left, right]] of Object.entries(ENDS)) {
    const id = Number(key);
    if (!doc.characters[id]) continue;
    const s = shapeOf(doc, id, 'wide'), long = goOn(s, left, right);
    replace(id, DETAILED.has(id) ? joinShapes([spread(s, left.by * 1.25, right.by * 1.25), long]) : long);
  }
  for (const { id, line, by } of FISTS) if (doc.characters[id]) replace(id, bend(shapeOf(doc, id, 'wide'), line, by));
  if (doc.characters[LINTEL]) replace(LINTEL, mapShape(shapeOf(doc, LINTEL, 'wide'), (x, y) => [x, y < 20 ? y - LINTEL_UP * 20 : y]));
  if (doc.characters[WAVES]) replace(WAVES, spread(shapeOf(doc, WAVES, 'wide'), 14, 17));
  for (const [id, [step, rows]] of TILES) if (doc.characters[id]) replace(id, repeat(shapeOf(doc, id, 'wide'), step, rows));
}

/** Objects that the movie shows only while they are on its stage. They come in or go out at a steady speed, but appear
 *  or vanish at the edge of the stage, in full view of the 16:9 box. The mod carries them on. */
interface Travel {
  /** The first or the last tick at which the movie has the objects. */
  edge: number;
  /** The ticks (all before `edge`, or all after it) that get the objects. */
  from: number;
  to: number;
  /** The root depths of the objects. */
  depths: readonly [number, number];
}

const TRAVELS: readonly Travel[] = [
  // the doors of the restaurant slide out
  { edge: 18, from: 19, to: 20, depths: [24, 25] },
  // the arm of Orin puts the plate on the table and goes
  { edge: 1028, from: 1027, to: 1027, depths: [20, 20] },
  { edge: 1055, from: 1056, to: 1057, depths: [18, 18] },
  // the first piece of meat flies off
  { edge: 1329, from: 1330, to: 1330, depths: [23, 23] },
  // Keine goes out as the picture moves on to the tengu
  { edge: 2284, from: 2285, to: 2285, depths: [5, 16] },
  // Ran comes into the picture beside the great fan
  { edge: 2625, from: 2618, to: 2624, depths: [84, 85] },
];

/** `a` moved on by `n` ticks: the step from `b` to `a`, `n` times more. */
function moved(a: Matrix, b: Matrix, n: number): Matrix {
  const det = b.a * b.d - b.b * b.c;
  const back: Matrix = {
    a: b.d / det, b: -b.b / det, c: -b.c / det, d: b.a / det,
    tx: (b.c * b.ty - b.d * b.tx) / det, ty: (b.b * b.tx - b.a * b.ty) / det,
  };
  const step = mul(a, back);
  let m = a;
  for (let i = 0; i < n; i++) m = mul(step, m);
  return { ...m, tx: Math.round(m.tx), ty: Math.round(m.ty) };
}

/** The objects to add on each tick of `TRAVELS`. */
export function travels(doc: SwfDoc): Map<number, Instance[]> {
  const player = clipPlayback(doc).player;
  const at = (tick: number) => new Map([...player.at(tick).children].map(([d, c]) => [d, { char: c.char, matrix: c.matrix, cx: c.cx }]));
  const out = new Map<number, Instance[]>();
  for (const { edge, from, to, depths: [low, high] } of TRAVELS) {
    const into = from > edge ? -1 : 1;
    const beyond = at(edge - into), first = at(edge), next = at(edge + into);
    for (let tick = from; tick <= to; tick++) {
      const objects: Instance[] = [];
      for (const [depth, c] of first) {
        const inner = next.get(depth);
        // what the movie still has after the edge goes on by itself. Another object can take its depth
        if (depth < low || depth > high || !inner || beyond.get(depth)?.char === c.char) continue;
        const o = object({ char: c.char, depth: depth + 0.01, matrix: moved(c.matrix, inner.matrix, Math.abs(tick - edge)), cx: c.cx });
        o.key = `wide:${edge}:${depth}`;
        objects.push(o);
      }
      out.set(tick, objects);
    }
  }
  return out;
}

/** The doors with paper windows at the start (shape ids), and the way that each opens. The wall beside them is the same:
 *  a copy of the door one door further out. Their width (px of the shape). */
const DOORS: ReadonlyMap<number, -1 | 1> = new Map([[41, 1], [42, -1]]);
const DOOR_WIDTH = 306;

/** An edit that adds the art of the sides to a tick. */
export function sides(doc: SwfDoc): (tick: number, f: ModFrame) => void {
  const carried = travels(doc);
  return (tick, f) => {
    for (const o of carried.get(tick) ?? []) f.add(o);
    if (tick > 40) return;
    for (const c of [...f.root.children.values()]) {
      const way = DOORS.get(c.char);
      if (way) f.add({ ...c, depth: c.depth - 0.1, matrix: mul(c.matrix, { a: 1, b: 0, c: 0, d: 1, tx: way * DOOR_WIDTH * 20, ty: 0 }), key: `${c.key}:wide`, cache: undefined, dirty: undefined });
    }
  };
}
