// Art for the sides of the 16:9 picture of Cirno's Perfect Math Class: places where the movie has nothing outside its
// 4:3 stage. All of it comes from the art of the movie itself.
import type { Matrix, Shape, SwfDoc } from '../../src/format/doc';
import { mul } from '../../src/geom';
import { object, type Define, type ModFrame } from '../../src/mod';
import { clipPlayback, type Instance } from '../../src/play';
import { mapPath, pathBox, rect, shapeOf, solid, subpaths } from '../kit';

/** Objects that the movie shows only while they are on its stage. They come in or go out through the side at a steady
 *  speed, but appear or vanish at the edge of the stage, in full view of the 16:9 box. The mod carries them on. */
interface Travel {
  /** The first or the last tick at which the movie has the objects. */
  edge: number;
  /** The ticks (all before `edge`, or all after it) that get the objects. */
  from: number;
  to: number;
  /** The root depths of the objects. */
  depths: readonly [number, number];
  /** The ticks after which the drawings of the objects repeat (hair and skirt in the wind). Default: one drawing. */
  cycle?: number;
}

const TRAVELS: readonly Travel[] = [
  // Marisa flies in on the title, and out of it (her broom goes with the flame behind it)
  { edge: 336, from: 327, to: 335, depths: [118, 129], cycle: 6 },
  { edge: 450, from: 451, to: 460, depths: [121, 129], cycle: 6 },
  // the bus drives in, three times
  { edge: 1354, from: 1353, to: 1353, depths: [4, 15] },
  { edge: 1506, from: 1504, to: 1505, depths: [8, 55] },
  { edge: 1677, from: 1675, to: 1676, depths: [5, 51] },
  // Patchouli, Remilia and Sakuya slide out
  { edge: 1572, from: 1573, to: 1575, depths: [56, 69] },
  { edge: 1735, from: 1736, to: 1737, depths: [67, 84] },
  { edge: 1746, from: 1747, to: 1749, depths: [52, 66] },
  // Eirin comes in at the explosion
  { edge: 2273, from: 2272, to: 2272, depths: [29, 38] },
  // Cirno swings out round the clock, down through the lower left corner of the 16:9 box
  { edge: 2435, from: 2436, to: 2449, depths: [10, 22], cycle: 6 },
  // Cirno runs in beside Suwako
  { edge: 2525, from: 2524, to: 2524, depths: [22, 35] },
];

/** `a` moved on by `n` ticks: the step from `b` to `a`, `n` times more. A step that turns and grows stays on its curve. */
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
function travels(doc: SwfDoc): Map<number, Instance[]> {
  const player = clipPlayback(doc).player;
  const at = (tick: number) => new Map([...player.at(tick).children].map(([d, c]) => [d, { char: c.char, matrix: c.matrix, cx: c.cx, clip: c.clip, filters: c.filters }]));
  const out = new Map<number, Instance[]>();
  for (const { edge, from, to, depths: [low, high], cycle = 1 } of TRAVELS) {
    const into = from > edge ? -1 : 1;
    const beyond = at(edge - into), first = at(edge), next = at(edge + into);
    const drawings = Array.from({ length: cycle }, (_, i) => at(edge + into * i));
    for (let tick = from; tick <= to; tick++) {
      const n = Math.abs(tick - edge);
      const drawing = drawings[(cycle - (n % cycle)) % cycle]!;
      const objects: Instance[] = [];
      for (const [depth, c] of first) {
        const speed = next.get(depth);
        if (depth < low || depth > high || beyond.has(depth) || !speed) continue;
        const o = object({ char: drawing.get(depth)?.char ?? c.char, depth: depth + 0.01, matrix: moved(c.matrix, speed.matrix, n), cx: c.cx });
        o.key = `wide:${edge}:${depth}`;
        o.filters = c.filters;
        objects.push(o);
      }
      out.set(tick, objects);
    }
  }
  return out;
}

/** The wall with the octagonal window (shape id). It ends some px outside the stage: the panels and the rails with
 *  their rivets go on this far (twips, in the space of the shape). */
const WALL = 639, WALL_MORE = 1200;
/** One path of a shape. */
type ShapePath = Shape['paths'][number];
/** The step of the rivets of a rail. */
const RIVETS = 390;

/** What goes over the wall at its left and right edge: the panel, the rails and a rivet on each. The ends of the rails
 *  have an outline, which this covers. */
function wallSides(doc: SwfDoc): Shape {
  const s = shapeOf(doc, WALL, 'wide');
  const outline = s.paths[2]!, rail = s.paths[3]!, dot = s.paths[4]!, panel = s.paths[5]!;
  const { xmin, xmax, ymin, ymax } = s.bounds;
  const ends = [{ from: xmin - WALL_MORE, to: xmin + 62, by: -RIVETS }, { from: xmax - 62, to: xmax + WALL_MORE, by: RIVETS }];
  /** The bands across of the rails in `p`: their top and bottom. */
  const bands = (p: ShapePath) => {
    const boxes = subpaths(p.path).map(pathBox).filter((b) => b.xmax - b.xmin > 1000 && b.xmin < 100);
    return ends.flatMap((e) => boxes.flatMap((b) => rect({ xmin: e.from, xmax: e.to, ymin: b.ymin, ymax: b.ymax })));
  };
  /** The outermost rivets in `p`, one step further out. */
  const rivets = (p: ShapePath) => subpaths(p.path).flatMap((c) => {
    const b = pathBox(c);
    if (b.xmax - b.xmin > 200) return [];
    const e = b.xmax < xmin + RIVETS ? ends[0]! : b.xmin > xmax - RIVETS ? ends[1]! : undefined;
    return e ? mapPath(c, (x, y) => [x + e.by, y]) : [];
  });
  const walls = ends.flatMap((e) => rect({ xmin: e.from, xmax: e.to, ymin: ymin - WALL_MORE, ymax: ymax + WALL_MORE }));
  return {
    ...s,
    bounds: { xmin: xmin - WALL_MORE, xmax: xmax + WALL_MORE, ymin: ymin - WALL_MORE, ymax: ymax + WALL_MORE },
    paths: [{ ...panel, path: walls }, { ...outline, path: bands(outline) }, { ...rail, path: [...bands(rail), ...rivets(rail)] }, { ...dot, path: rivets(dot) }],
  };
}

/** The forest behind Suwako, in colour and in grey (shape ids): the scale of its art and where that has its origin (twips),
 *  in the units of the colour one. Both end some px outside the stage. */
const FORESTS: ReadonlyMap<number, { k: number; tx: number; ty: number }> = new Map([
  [873, { k: 1, tx: 0, ty: 0 }],
  [926, { k: 0.67518, tx: -1, ty: 0 }],
]);
/** The forest of the first shot (shape id): the same art twice, side by side, joined by the artist. The scale of its
 *  art, and the origin of the left and of the right copy (twips). */
const LONG_FOREST = 41, LONG_SCALE = 0.612, COPIES = [{ tx: -4416, ty: 192 }, { tx: 4403, ty: 32 }] as const;
/** The greys of the grey forest for the fills of the long one (the red of each fill, which is different for all). */
const GREYS: ReadonlyMap<number, number> = new Map([
  [72, 75], [87, 75], [193, 224], [111, 64], [49, 56], [62, 75], [76, 103], [97, 144], [158, 115], [86, 124], [130, 75],
  [133, 64], [113, 75], [88, 75], [115, 74], [96, 75], [107, 75], [91, 75],
]);

/** Points of the long forest at the joint of its two copies, where the ground has a step, and where they go (twips): the
 *  edges of the bushes and of the ground then run on in one line. */
const JOINT: ReadonlyMap<string, readonly [number, number]> = new Map([
  ['-55,2199', [-600, 2165]], ['-362,1997', [-400, 1950]], ['-307,1905', [-290, 1915]],
  ['-178,1960', [-178, 1925]], ['-55,1925', [-55, 1905]], ['-55,1865', [40, 1885]],
]);

/** The long forest without the step at its joint. */
function smoothForest(doc: SwfDoc): Shape {
  const s = shapeOf(doc, LONG_FOREST, 'wide');
  return { ...s, paths: s.paths.map((p) => ({ ...p, path: mapPath(p.path, (x, y) => JOINT.get(`${x},${y}`) ?? [x, y]) })) };
}

/** Forest `s` in grey. */
function greyForest(s: Shape): Shape {
  const fills = s.fills.map((f) => {
    if (f.type !== 'solid') return f;
    const g = GREYS.get(f.color[0]) ?? f.color[0];
    return { ...f, color: [g, g, g, f.color[3]] as typeof f.color };
  });
  return { ...s, fills };
}

/** An edit that puts the long forest in place of the forests behind Suwako: right of the middle with its left copy over
 *  the art of the shot, left of the middle with its right copy, so the art goes on to both sides. */
function longForest(define: Define, doc: SwfDoc): (f: ModFrame) => void {
  const long = smoothForest(doc);
  const chars = new Map([[873, define(long).id], [926, define(greyForest(long)).id]]);
  const far = 40000;
  const half = (xmin: number, xmax: number) => define(solid([rect({ xmin, xmax, ymin: -far, ymax: far })], [0, 0, 0, 255])).id;
  const halves = [half(0, far), half(-far, 0)];
  return (f) => {
    for (const c of [...f.root.children.values()]) {
      const unit = FORESTS.get(c.char);
      if (!unit) continue;
      const space = mul(c.matrix, { a: unit.k, b: 0, c: 0, d: unit.k, tx: unit.tx, ty: unit.ty });
      f.remove({ path: [c.depth] });
      COPIES.forEach(({ tx, ty }, i) => {
        const depth = c.depth + i / 10, k = 1 / LONG_SCALE;
        const mask = object({ char: halves[i]!, depth, matrix: space });
        mask.clip = depth + 0.05;
        f.add(mask);
        const o = object({ char: chars.get(c.char)!, depth: depth + 0.05, matrix: mul(space, { a: k, b: 0, c: 0, d: k, tx: -tx * k, ty: -ty * k }), cx: c.cx });
        o.visible = c.visible;
        f.add(o);
      });
    }
  };
}

/** An edit that adds the art of the sides to a tick. */
export function sides(define: Define, doc: SwfDoc): (tick: number, f: ModFrame) => void {
  const carried = travels(doc);
  const wall = define(wallSides(doc)).id;
  const forest = longForest(define, doc);
  return (tick, f) => {
    forest(f);
    for (const o of carried.get(tick) ?? []) f.add(o);
    for (const c of [...f.root.children.values()]) {
      if (c.char === WALL) f.add({ ...c, char: wall, depth: c.depth + 0.1, key: `${c.key}:sides`, cache: undefined, dirty: undefined });
    }
  };
}
