// Overdrive in 16:9: the whole stage height, with the sides of the 4:3 stage widened to 16:9 (480x360 px to
// 640x360 px, centred). Nothing of the stage is cut off.
// - The movie covers what is outside the stage with a frame: the mod removes it.
// - Backgrounds that end at the sides of the stage (gradients, flat colours, stripes, full-stage flashes) stretch
//   sideways about the centre of the stage. Shapes with bands and art on them (the white band with the rabbit, the
//   game bars, the dark wall with the round panel, the night sky of the slope, the wall of the game room) get only
//   their bands widened. Two rooms whose art ends a little before the sides stretch a little.
// - Rows of rabbit icons and the rising crowd of rabbits get more rabbits at their ends; the sunburst, a close-up
//   and the lightnings grow to reach the sides; one figure moves out; the speech bubble of the formula widens.
// - Figures and rooms that end just past the stage get their missing parts (art.ts).
// - Some shots show the picture between two dark bars: the mod removes the bars, so the picture fills the height;
//   the lyric line of the lower bar moves up to the sky, with the edges of sub.ts.
import { playRange, type DocCharacter, type Matrix, type Rgba, type Shape } from '../../src/format/doc';
import { box, mul } from '../../src/geom';
import { defineMod, object, type Box } from '../../src/mod';
import type { Instance } from '../../src/play';
import { mapShape, pathBox, shapeOf, subpaths, subset, widen } from '../kit';
import { relook } from '../sub';
import { sideArt } from './art';
import { LYRIC, SUB } from './sub';

/** The 16:9 box around the stage (twips). */
const WIDE: Box = { x: -1600, y: 0, width: 12800, height: 7200 };
/** The frame that covers what is outside the stage. */
const FRAME = 25;
/** The stretch of a band: x about the centre of the stage, 480 px to 640 px. */
const K = 4 / 3;
/** The stretch of a background: a little more than `K`, because some backgrounds stop a part of a px inside the stage. */
const BACK_K = 1.345;
const STRETCH_M = { a: BACK_K, b: 0, c: 0, d: 1, tx: 4800 * (1 - BACK_K), ty: 0 };

/** The backgrounds that stretch, by character id. */
const STRETCH = new Set([
  // stripes, gradients and flat colours
  17, 33, 37, 50, 144, 149, 153, 154, 155, 156, 157, 158, 159, 160, 162, 166, 169, 202, 212, 249, 251, 252, 271, 286,
  325, 332, 338, 342, 362, 385, 576,
  // the dark band of the end card, the vertical lines behind the demon
  575, 596, 294, 295,
  // flashes and wipes over the whole stage
  137, 139, 142, 143, 257, 266, 282, 287, 319, 515, 553, 555, 574, 582,
]);
/** The gradients of `STRETCH` that start a part of a px (up to 0.3 px) below the top of the stage, where a light line would
 *  show: they stretch a little upright too. The stripes must not: their lines are on whole pixels. */
const LOW = new Set([202, 251, 252]);
const LOW_K = 1.004;
const LOW_M = { ...STRETCH_M, d: LOW_K, ty: 3600 * (1 - LOW_K) };

/** Shapes whose bands widen: the x of the centre of the stage in their space (twips) and the part of the width of
 *  the shape that a band spans at least (the bars of the game screen are two halves), or the paths that widen whole,
 *  and the stretch (default `K`). */
const WIDEN: [number, number, number | ReadonlySet<number>, number?][] = [
  [146, 0, 0.9], [263, 285, new Set([0])], [320, 0, 0.4], [321, 0, 0.4], [433, 4800, 0.9],
  // the gradient of the eye drops (a quick cut back to it): the eye keeps its form
  [254, 4800, 0.9],
  // the game room: the ceiling (beams with holes for the panels, the panels) and the cornice under it; the wall is
  // wide already. The cornice must pass the sides when the room is at its smallest.
  [340, 0, new Set([0, 1, 2, 3, 4, 5]), 1.4],
];

/** Rooms whose art ends a little before the sides: a small stretch about the centre of the stage. */
const NUDGE: [number, number][] = [[341, 1.03], [378, 1.12]];

/** Rows of icons and the shift of a copy of the row (twips: the count of icons times their distance): copies go on
 *  at both ends. The walls of "OVER DRIVE!" (shapes 48 and 49, 9.7 s) are rows too: 3 columns 2854 twips apart. So are
 *  the rows of Tewis that slide across under the moon (shapes 114 and 168, bitmaps of 15 Tewis 1186 twips apart). Each
 *  Tewi stands over the one to its right, so the left copy goes over the row and the right copy under it. */
const ROWS: [number, number][] = [[145, 9 * 1289], [48, 3 * 2854], [49, 3 * 2854], [114, 15 * 1186], [168, 15 * 1186]];

/** The strips of words that scroll behind the rabbits: 8 words, `period` twips long. The strip of 147 goes left and that
 *  of 203 goes right, so in 16:9 its end comes in at the side it comes from: one more strip follows it there. */
const STRIPS = new Map([[147, 8 * 3426], [203, -8 * 3423]]);

/** The flying girl of the game (root depth, ticks 2466..2495) flies in from the left side of the stage: in 16:9 she
 *  starts `dx` twips further out, and the way to her place at `x` gets longer. */
const FLY = { depth: 20, from: 2466, to: 2495, x: 4662, dx: 90 * 20, start: -790 };

/** Objects of the root that fly in from just past a side of the stage and slow down for `ENTER_TICKS` ticks: the pointing
 *  girl (204) and four lines of words. In 16:9 the first tick shows a part of them inside the picture, so the way from
 *  their first place to their place at the end gets this much longer. */
const ENTER = new Map([[204, 1.32], [398, 1.25], [399, 1.3], [409, 1.15], [410, 1.24]]);
const ENTER_TICKS = 15;

/** The hopping rabbit girl (148) goes from the display list while she falls past the lower left corner of the stage. In
 *  16:9 she is still in the picture there, so she falls on for `TAIL_TICKS` ticks as she fell before. */
const HOPPER = 148;
const TAIL_TICKS = 7;

/** Art that grows about its own origin by `kx` and `ky` and moves by `dx` (twips of the art): the sunburst (it turns),
 *  so that it reaches the corners; the close-up of the angry rabbit, so that the cut edge of her hair goes out
 *  of the picture; the lightnings between the two players, which start at the side of the stage or a little past it,
 *  grow sideways about their other end. */
const GROW: [number, number, number, number][] = [
  [259, 1.25, 1.25, 0], [383, 1.1, 1.1, -1200],
  [333, 1.08, 1, 3114 * (1 - 1.08)], [335, 1.24, 1, 2634 * (1 - 1.24)], [336, 1.52, 1, 1987 * (1 - 1.52)],
];

/** Figures that move sideways (twips): the white-haired girl of the night two-shot, so that the cut edge of her shirt
 *  goes out of the picture; the IOSYS mark (shape 38) in the lower right corner of the stage goes to the corner of the
 *  picture. */
const SHIFT = new Map([[356, -1300], [358, -1300], [361, -1300], [38, 1600], [581, 1600]]);

/** The crowd of rabbits that rises in two rows (char 89, ticks 741..885): the rabbits at the ends of each row (by
 *  depth) get copies further out at the distance of the row (twips), so that the rows reach the sides. */
const CROWD_RABBIT = 89;
const CROWD = new Map([[121, [-1305]], [114, [1305]], [65, [-1186, -2372]], [58, [1186, 2372]]]);

/** The speech bubble of the formula (char 441, a box with a tail): its sides go out to the sides of the picture, the
 *  tail keeps its place. Paths and the x ranges (twips) that do not change. */
const BUBBLE = 441;
const BUBBLE_PATHS = new Set([0, 1, 2]);
const BUBBLE_KEEP: readonly [number, number] = [-2800, 1500];
const BUBBLE_SIDE = 6600;

/** The pan from the doctor (on the stage at the start) to Eirin and the poster (on the stage at the end), ticks
 *  7529..7852: the camera moves the room by `span` twips. In 16:9 the shot that is not on the stage shows at a side,
 *  so it moves out by `push` twips more, in step with the pan (the x of the wall gives the step). `left`: the root
 *  depths of the poster with its mask and text, and the characters of Eirin. `doctor`: the shape of the doctor; it
 *  also holds Eirin's cap (its contours left of `capX` twips), which stays with her. */
const PAN = {
  from: 7529, to: 7852, wall: 556, span: 420 * 20, push: 120 * 20,
  leftDepths: [2, 12] as const, left: new Set([561, 562]), doctor: 563, capX: -2000,
};

/** The bars of the shots between bars: morph wipes, the thin frame of the picture, and shapes with the bars and art
 *  (path 0 is the bars). */
const BAR_PARTS = new Set([174, 195, 196]);
const BARS_AND_ART = [216, 217, 220, 221, 250, 255, 256, 258];
const DARK: Rgba = [83, 80, 90, 255];
/** The lyric line in the lower bar (root depth 21, ticks 1604..1678): with the bars gone the faces fill the bottom, so
 *  it moves up to the empty sky at the top (twips) with the look of sub.ts. */
const BAR_LYRIC = 21;
const BAR_LYRIC_TICKS = [1604, 1678];
const BAR_LYRIC_UP = 5600;

/** Shape `s` with the x of the points of paths `paths` that are outside `keep` moved out, so that the outer points
 *  (the box of the shape) reach `side` on each side. */
function spread(s: Shape, paths: ReadonlySet<number>, keep: readonly [number, number], side: number): Shape {
  const [x0, x1] = keep;
  const kl = (side + x0) / (x0 - s.bounds.xmin);
  const kr = (side - x1) / (s.bounds.xmax - x1);
  const out = s.paths.map((dp, n) => {
    if (!paths.has(n)) return dp;
    const path = [...dp.path];
    for (let i = 0; i < path.length;) {
      const m = path[i] === 2 ? 2 : 1;
      for (let j = 0; j < m; j++) {
        const x = path[i + 1 + j * 2]!;
        path[i + 1 + j * 2] = Math.round(x < x0 ? x0 + (x - x0) * kl : x > x1 ? x1 + (x - x1) * kr : x);
      }
      i += 1 + m * 2;
    }
    return { ...dp, path };
  });
  return { ...s, bounds: { ...s.bounds, xmin: -side, xmax: side }, paths: out };
}

/** Shapes of dark bars only: two or more dark full-width strips. One strip is not a pair of bars: the movie uses it
 *  as the letters I and l, as a mask and as a dark cover of the stage. */
function bars(c: DocCharacter): c is Shape {
  if (c.kind !== 'shape' || c.lines.length || !c.paths.length) return false;
  if (!c.fills.every((f) => f.type === 'solid' && f.color.every((v, i) => v === DARK[i]))) return false;
  if (c.paths.reduce((n, p) => n + subpaths(p.path).length, 0) < 2) return false;
  return c.paths.every((p) => subpaths(p.path).every((s) => {
    const b = pathBox(s);
    return b.xmax - b.xmin >= 9500 && b.ymax - b.ymin <= 2400;
  }));
}

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'lroom_overdrive',
  stage: WIDE,
  load: (define, doc, replace) => {
    for (const [id, s] of sideArt(doc)) replace(id, s);
    const swaps = new Map<number, number>();
    for (const [id, cx, part, k = K] of WIDEN) swaps.set(id, define(widen(shapeOf(doc, id, 'wide'), cx, k, part)).id);
    // room 378: its upper/middle tatami mats and border subpaths end at x ±4800; pull their outer edges out to ±6400
    swaps.set(378, define(mapShape(shapeOf(doc, 378, 'wide'), (x, y) => [x >= 4790 ? 6400 : x <= -4790 ? -6400 : x, y], (k) => k <= 3)).id);
    for (const [id, to] of relook(define, doc, [LYRIC], SUB, 0.7)) swaps.set(id, to);
    for (const id of BARS_AND_ART) swaps.set(id, define(subset(shapeOf(doc, id, 'wide'), (k) => k !== 0)).id);
    swaps.set(BUBBLE, define(spread(shapeOf(doc, BUBBLE, 'wide'), BUBBLE_PATHS, BUBBLE_KEEP, BUBBLE_SIDE)).id);
    const frames = doc.root.frames, from = playRange(doc).from;
    /** The matrix that frame `k` of the root gives the object at `depth`. */
    const placeAt = (k: number, depth: number): Matrix | undefined => {
      for (const o of frames[k]?.ops ?? []) if (o.op === 'place' && o.depth === depth && o.matrix) return o.matrix;
      return undefined;
    };
    const enters = new Map<string, { first: number; rest: number; k: number }>();
    /** The girls that fall on, by tick. */
    const falls = new Map<number, Instance[]>();
    frames.forEach((fr, k) => fr.ops.forEach((o, n) => {
      if (o.op === 'place' && o.char !== undefined && ENTER.has(o.char)) {
        const rest = placeAt(k + ENTER_TICKS, o.depth);
        if (o.matrix && rest) enters.set(`${k}:${n}`, { first: o.matrix.tx, rest: rest.tx, k: ENTER.get(o.char)! });
      }
      if (o.op !== 'place' || o.char !== HOPPER) return;
      let end = k + 1;
      while (end < frames.length && !frames[end]!.ops.some((p) => p.op === 'remove' && p.depth === o.depth)) end++;
      const a = placeAt(end - 3, o.depth), b = placeAt(end - 2, o.depth), c = placeAt(end - 1, o.depth);
      if (!a || !b || !c) return;
      let ty = c.ty, vy = c.ty - b.ty;
      for (let i = 0; i < TAIL_TICKS; i++) {
        vy += c.ty - 2 * b.ty + a.ty;
        ty += vy;
        const t = end - from + i, matrix = { ...c, tx: c.tx + (c.tx - b.tx) * (i + 1), ty };
        falls.set(t, [...(falls.get(t) ?? []), object({ char: HOPPER, depth: o.depth + 0.3, matrix })]);
      }
    }));
    const gone = new Set([FRAME, ...BAR_PARTS]);
    for (const [id, c] of Object.entries(doc.characters)) if (bars(c)) gone.add(Number(id));
    // the rows and strips by the place op of the root: the English and the HQ mod give some of them other characters
    const placed = (chars: ReadonlyMap<number, number>) => new Map(doc.root.frames.flatMap((fr, k) => fr.ops.flatMap((o, n): [string, number][] => {
      const shift = o.op === 'place' && o.char !== undefined ? chars.get(o.char) : undefined;
      return shift === undefined ? [] : [[`${k}:${n}`, shift]];
    })));
    const rows = placed(new Map(ROWS)), strips = placed(STRIPS);
    // a room can also widen its bands: then the nudge goes to its new shape
    const nudges = new Map(NUDGE.map(([id, k]) => [swaps.get(id) ?? id, { a: k, b: 0, c: 0, d: 1, tx: 4800 * (1 - k), ty: 0 }]));
    const nudged = new Set(nudges.keys());
    const grows = new Map(GROW.map(([id, kx, ky, dx]) => [id, { a: kx, b: 0, c: 0, d: ky, tx: dx, ty: 0 }]));
    const shifted = new Set(SHIFT.keys());
    const doctor = shapeOf(doc, PAN.doctor, 'wide');
    const cap = define(subset(doctor, (_k, b) => b.xmin < PAN.capX)).id;
    const doctorOnly = define(subset(doctor, (_k, b) => b.xmin >= PAN.capX)).id;
    const grown = new Set(grows.keys());
    /** True when the object covers the width of the stage or more (a morph has no box: it is a flash or a wipe). */
    const spans = (c: Instance): boolean => {
      const ch = doc.characters[c.char];
      if (ch?.kind !== 'shape') return true;
      const b = box(c.matrix, ch.bounds);
      return b.xmax - b.xmin >= 9000;
    };
    return (tick, f) => {
      f.remove({ char: gone });
      if (tick >= BAR_LYRIC_TICKS[0]! && tick <= BAR_LYRIC_TICKS[1]!) {
        f.edit({ path: [BAR_LYRIC] }, (c) => {
          c.matrix = { ...c.matrix, ty: c.matrix.ty - BAR_LYRIC_UP };
        });
      }
      f.swap(swaps);
      f.edit({ char: STRETCH }, (c) => {
        // a mask (the white panel of the manga) keeps its box, and so does a small copy (a letter, a panel)
        if (c.clip === undefined && spans(c)) c.matrix = mul(LOW.has(c.char) ? LOW_M : STRETCH_M, c.matrix);
      });
      f.edit({ char: nudged }, (c) => {
        c.matrix = mul(nudges.get(c.char)!, c.matrix);
      });
      f.edit({ char: grown }, (c) => {
        c.matrix = mul(c.matrix, grows.get(c.char)!);
      });
      f.edit({ char: shifted }, (c) => {
        c.matrix = { ...c.matrix, tx: c.matrix.tx + SHIFT.get(c.char)! };
      });
      if (tick >= FLY.from && tick <= FLY.to) {
        const k = 1 + FLY.dx / (FLY.x - FLY.start);
        f.edit({ path: [FLY.depth] }, (c) => { c.matrix = { ...c.matrix, tx: FLY.x - (FLY.x - c.matrix.tx) * k }; });
      }
      if (tick >= PAN.from && tick <= PAN.to) {
        let wall: Instance | undefined;
        for (const c of f.root.children.values()) if (c.char === PAN.wall) wall = c;
        const p = Math.min(1, Math.max(0, (wall?.matrix.tx ?? 0) / PAN.span));
        const [d0, d1] = PAN.leftDepths;
        const out: number[] = [];
        let doc0: Instance | undefined;
        for (const c of f.root.children.values()) {
          if ((c.depth >= d0 && c.depth <= d1) || PAN.left.has(c.char)) out.push(c.depth);
          else if (c.char === PAN.doctor) doc0 = c;
        }
        for (const depth of out) f.edit({ path: [depth] }, (c) => { c.matrix = { ...c.matrix, tx: c.matrix.tx - PAN.push * (1 - p) }; });
        if (doc0) {
          f.edit({ path: [doc0.depth] }, (c) => {
            c.char = cap;
            c.matrix = { ...c.matrix, tx: c.matrix.tx - PAN.push * (1 - p) };
          });
          f.add({ ...doc0, char: doctorOnly, depth: doc0.depth + 0.5, key: `${doc0.key}:doctor`, matrix: { ...doc0.matrix, tx: doc0.matrix.tx + PAN.push * p } });
        }
      }
      for (const c of f.root.children.values()) {
        const e = enters.get(c.key);
        if (!e || (c.matrix.tx - e.rest) * (e.first - e.rest) <= 0) continue;
        f.edit({ path: [c.depth] }, (m) => { m.matrix = { ...m.matrix, tx: e.rest + (m.matrix.tx - e.rest) * e.k }; });
      }
      // more icons at both ends of each row
      const copies: Instance[] = [];
      for (const c of f.root.children.values()) {
        if (c.char === CROWD_RABBIT) {
          for (const [i, dx] of (CROWD.get(c.depth) ?? []).entries()) {
            copies.push({ ...c, depth: c.depth + 0.1 * (i + 1), key: `${c.key}:crowd${i}`, matrix: { ...c.matrix, tx: c.matrix.tx + dx } });
          }
        }
        const strip = strips.get(c.key);
        if (strip !== undefined) copies.push({ ...c, depth: c.depth + 0.1, key: `${c.key}:strip`, matrix: { ...c.matrix, tx: c.matrix.tx + strip } });
        const shift = rows.get(c.key);
        if (shift === undefined) continue;
        copies.push({ ...c, depth: c.depth + 0.1, key: `${c.key}:left`, matrix: mul(c.matrix, { a: 1, b: 0, c: 0, d: 1, tx: -shift, ty: 0 }) });
        copies.push({ ...c, depth: c.depth - 0.1, key: `${c.key}:right`, matrix: mul(c.matrix, { a: 1, b: 0, c: 0, d: 1, tx: shift, ty: 0 }) });
      }
      // the girl falls on while her shot goes on (it has a strip of words)
      if ([...f.root.children.values()].some((c) => strips.has(c.key))) copies.push(...(falls.get(tick) ?? []));
      for (const c of copies) f.add(c);
    };
  },
});
