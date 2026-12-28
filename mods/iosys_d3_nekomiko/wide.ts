// Neko Miko Reimu in 16:9. The stage is 480 x 350 px; the mod shows the full height in a 16:9 box (622 x 350 px)
// centred on the stage, and fills the new side areas on every shot. The movie covers what is outside the stage with a
// black frame (root depth 297): the mod removes it. Most backgrounds are drawn as far as the stage edges and end there
// in a straight vertical edge: the mod draws them wider. Of each such shape it keeps a copy whose lines and colours go
// on past that edge in their own directions (edges.ts `extendEdge`), to the edge of the box. An object gets the
// wide copy while that edge is outside the stage, so art that moves in from the side keeps its leading edge. Rows of
// copies (the circles of the wipes, the row of Reimus in the band) get more copies at their own period (`ROWS`).
// Shots whose art cannot go on so get shapes of their own (art.ts).
import type { Matrix, Rect, Shape, SwfDoc } from '../../src/format/doc';
import { IDENTITY } from '../../src/format/reader';
import { box, mul } from '../../src/geom';
import { defineMod, object, type Box } from '../../src/mod';
import type { Instance } from '../../src/play';
import { mapPath, mapShape, pathBox, rect, shapeOf, solid, subpaths, widen, type Move } from '../kit';
import {
  extendBubbleMask, extendBubbleRim, extendDangoReimu, extendHills, extendMarisa, extendSea, extendShrine,
  extendVeranda, extendVerandaLight, extendYeah,
} from './art';
import { extendEdge, fillGrid } from './edges';

/** The 16:9 box around the stage height. */
const FULL: Box = { x: -1422, y: 0, width: 12444, height: 7000 };
const STAGE_W = 9600;

/** The black frame over all of the movie, at this root depth, that covers what is outside the stage. */
const FRAME = 297;

/** How far (twips, in the space of the shape) the art goes on past a cut edge. */
const OUT = 20000;

/** Scale by `k` about the point (`cx`, `cy`). */
function about(cx: number, cy: number, k: number): Move {
  return (x, y) => [cx + (x - cx) * k, cy + (y - cy) * k];
}

/** Matrix `m` with its local space `k` times as large about the local point (`x`, `y`), which stays in place. */
function scaled(m: Matrix, k: number, x: number, y: number): Matrix {
  return {
    ...m, a: m.a * k, b: m.b * k, c: m.c * k, d: m.d * k,
    tx: m.tx + (1 - k) * (m.a * x + m.c * y), ty: m.ty + (1 - k) * (m.b * x + m.d * y),
  };
}

/** Shape `s` without its red guide lines (thin outlines that the art keeps outside the stage). */
function noGuides(s: Shape): Shape {
  return {
    ...s,
    paths: s.paths.filter((p) => {
      if (p.kind !== 'line') return true;
      const [r, g, b] = s.lines[p.style]!.color;
      return !(r === 255 && g === 0 && b === 0);
    }),
  };
}

/** Shape `s` whose art goes on past its cut edges: past `x0` at the left, past `x1` at the right. */
function wider(s: Shape, left: number | null, right: number | null): Shape {
  const l = left === null ? s : extendEdge(s, -1, left, OUT);
  return right === null ? l : extendEdge(l, 1, right, OUT);
}

/** The patterned panels: the ground (path 0), its border and the pattern (the last path: a box with the figures of
 *  the pattern as holes). */
const PANELS = new Set([479, 505, 508, 513, 519, 530, 534, 539]);
/** The pattern of the panels repeats every 1874.5 twips: a copy moves by 5 repeats. */
const REPEAT = 9373;

/** Panel `s` `k` times as wide about the centre of its ground: the ground and its border widen, and two copies of the
 *  pattern, one `REPEAT` to each side, fill the new ground. Where a copy covers the pattern it draws the same figures
 *  again. A copy ends at the ground: its box is cut there, and its holes past that line go. */
function panel(s: Shape, k: number): Shape {
  const ground = pathBox(s.paths[0]!.path);
  const w = widen(s, (ground.xmin + ground.xmax) / 2, k, new Set(s.paths.slice(0, -1).map((_p, n) => n)));
  const g = pathBox(w.paths[0]!.path);
  const pattern = w.paths[w.paths.length - 1]!;
  const contours = subpaths(pattern.path);
  // the box of the pattern is its widest contour
  const widths = contours.map((c) => { const b = pathBox(c); return b.xmax - b.xmin; });
  const outer = contours[widths.indexOf(Math.max(...widths))]!;
  const copies = [-REPEAT, REPEAT].map((dx) => {
    const cut = mapPath(outer, (x, y) => [Math.min(g.xmax, Math.max(g.xmin, x + dx)), y]);
    const holes = contours.flatMap((c) => {
      if (c === outer) return [];
      const b = pathBox(c);
      return b.xmin + dx > g.xmin && b.xmax + dx < g.xmax ? [mapPath(c, (x, y) => [x + dx, y])] : [];
    });
    return { ...pattern, path: [cut, ...holes].flat() };
  });
  return { ...w, paths: [...w.paths, ...copies] };
}

/** The x (twips) of the cut edges of `s`: a vertical line (a sixth of the height, 20 px at least) within 20 px of the
 *  least or the greatest x of the shape. The points past that line go out with it. Null for a side without one. */
function cutEdges(s: Shape): { x0: number | null; x1: number | null } {
  const tol = 30, near = 400, min = Math.max(400, (s.bounds.ymax - s.bounds.ymin) / 6);
  let lo = Infinity, hi = -Infinity;
  const lines: number[] = [];
  for (const p of s.paths) {
    let px = NaN, py = NaN;
    for (let k = 0; k < p.path.length;) {
      const op = p.path[k]!, n = op === 2 ? 2 : 1;
      const x = p.path[k + 1 + (n - 1) * 2]!, y = p.path[k + 2 + (n - 1) * 2]!;
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
      if (op === 1 && Math.abs(x - px) <= tol && Math.abs(y - py) >= min) lines.push((x + px) / 2);
      px = x;
      py = y;
      k += 1 + n * 2;
    }
  }
  const left = lines.filter((x) => x <= lo + near), right = lines.filter((x) => x >= hi - near);
  return {
    x0: left.length ? Math.max(...left) + tol : null,
    x1: right.length ? Math.min(...right) - tol : null,
  };
}

/** The wide copies of a shape (its least-x cut edge out, its greatest-x cut edge out, both) and the x of the edges. */
interface Wide { lo: number | null; hi: number | null; both: number | null; x0: number | null; x1: number | null }

/** Shapes that are never drawn wider: sliding doors (553) and shapes with custom wide art extensions. */
const NO_WARP = new Set([553, 51, 187, 188, 275, 306, 307, 308, 316, 321, 328, 329, 385, 555]);
/** Cut edges (x of the left and the right edge, twips) that `cutEdges` does not find: the ends of the thin black bars
 *  of the panels of the band of Reimus (485), the outer edge of the sliding door at the right of the room at 96 s
 *  (541: the inner edge of the door is a vertical line too). */
const EDGES = new Map<number, { x0: number | null; x1: number | null }>([
  [485, { x0: -3854, x1: 10192 }],
  [541, { x0: -7098, x1: 5416 }],
  // the bands behind the faces of the credits (14..23 s): three stripes, the lower thin one starts 30 px later
  ...[50, 81, 120, 174].map((id): [number, { x0: number; x1: number }] => [id, { x0: -170, x1: 9810 }]),
]);

/** Is the cut edge at local x `x` outside the stage under `m`, with the body of `r` (shape twips) towards the stage? */
function onEdge(m: Matrix, r: Rect, x: number | null): boolean {
  if (x === null) return false;
  const y = (r.ymin + r.ymax) / 2;
  const sx = m.a * x + m.c * y + m.tx, mid = m.a * ((r.xmin + r.xmax) / 2) + m.c * y + m.tx;
  return (sx <= 60 && mid > sx + 600) || (sx >= STAGE_W - 60 && mid < sx - 600);
}

/** Shots where layers (characters `chars`) take the wide copy of one side for the whole shot, also while that edge is
 *  inside the stage: their edge moves across the stage edge slowly, and the wide copy would pop in. */
interface Force { from: number; to: number; side: 'lo' | 'hi'; chars: ReadonlySet<number> }
const FORCES: Force[] = [
  // the first panel of the comic strip (54 s): it slides to the left from inside the stage
  { from: 1619, to: 1660, side: 'lo', chars: new Set([330, 331]) },
  // the room (96 s): the white sliding door at the right edge of the room goes on to the right
  { from: 2880, to: 3030, side: 'hi', chars: new Set([541]) },
];

/** Shots whose layers (characters `chars`) end inside the box in art that cannot go on so: the mod draws them
 *  `k` times as wide about their own centre. */
interface Stretch { from: number; to: number; k: number; chars: ReadonlySet<number> }

const STRETCHES: Stretch[] = [
  // the dream (48..54 s): a white vignette, a radial gradient over the stage that is clear in the middle; it becomes
  // an oval as wide as the box, so that only the corners stay white
  { from: 1442, to: 1617, k: 1.3, chars: new Set([324]) },
  // the band of Reimus between two pink bars: the mask of the flowers and the border lines of the band
  { from: 2150, to: 2880, k: 1.35, chars: new Set([43, 398]) },
];
/** Grounds with art on them that zoom (the flowers behind the yin-yang of the first shots, shape 13 in a sprite that
 *  scales): on each tick each grows evenly about its centre, just enough to cover the box across, so the flowers keep
 *  their form. */
const COVERS = new Set([13]);

/** The ticks of the band of Reimus, where the patterned panels are wider. */
const BAND_TICKS = [2150, 2880];
const PANEL_K = 1.35;

/** Rows of equal objects at the root, `shift` twips long: the mod adds a copy of each object one `shift` to the left
 *  and one to the right, where the copy is in the box. `chars`: the objects of the row. Without it, the row is each
 *  character that the root shows a multiple of 8 times (the row of Reimus: 4 Reimus and their 4 shadows). */
interface Row { from: number; to: number; shift: number; chars?: ReadonlySet<number> }
/** The circles of the wipes (three steps of one circle). */
const WIPE = new Set([302, 303, 304]);
const ROWS: Row[] = [
  // the wipe out of the shot of the coins (¥300): rows of 11 circles, 43.2 px apart
  { from: 1410, to: 1446, shift: 9504, chars: WIPE },
  // the wipe out of the sea: rows of 11 circles, 50 px apart
  { from: 1602, to: 1642, shift: 11000, chars: WIPE },
  // the band: 4 Reimus 142.9 px apart
  { from: 2150, to: 2880, shift: 11432 },
];

/** The last panel of the comic strip (55..60 s): its mask, its art and its black border. The strip moves to the left
 *  and the right edge of this panel comes into the box: the panel goes on to the right. In the art, the ground goes on
 *  to the right, and the ends of the rays of the sun (path 3) and of their shadow (path 2) move out from the centre of
 *  the sun, so the rays keep their angles. */
const AKI = { from: 1666, to: 1806, mask: 336, art: 337, border: 338 };
/** Points right of this x (twips) move: those of the mask, the border and the ground by `AKI_OUT`. */
const AKI_EDGE = 3600, AKI_OUT = 8000;
/** The centre of the sun (twips), the offset of the shadow of the rays, and the scale of the rays about the centre. */
const SUN: readonly [number, number] = [-2470, -1876], RAY_SHADOW: readonly [number, number] = [158, 90], RAY_K = 2.25;

/** The comic strip (54..60 s) moves to the left as one. The movie drops its first panel (tick 1731) and places its last
 *  one (tick 1686) when they are outside the stage, but they are still, or already, inside the box. The mod shows them
 *  on the ticks `from`..`to` too, at their distance `dx` (twips) from the middle panel, which is there all the time. */
interface Panel { from: number; to: number; dx: number; y: number; k: number; parts: readonly { char: number; depth: number; clip?: number }[] }
const STRIP_MIDDLE = { char: 329, depth: 19 };
const STRIP: readonly Panel[] = [
  { from: 1732, to: 1750, dx: -7188, y: 4359, k: 0.9453277587890625, parts: [{ char: 330, depth: 25 }, { char: 331, depth: 26, clip: 30 }, { char: 332, depth: 29 }] },
  { from: AKI.from, to: 1685, dx: 6532, y: 4205, k: 0.9160919189453125, parts: [{ char: AKI.mask, depth: 1, clip: 8 }, { char: AKI.art, depth: 7 }, { char: AKI.border, depth: 9 }] },
];

/** The wipe out of the shot of the coins (47 s) goes up. It opens at the bottom from tick 1428, but the movie changes
 *  the shot under it at tick 1435 only, so the coins and the "¥300" come back below the wipe. The wipe covers the
 *  middle of the picture on all of these ticks: the mod shows the next shot (Reimu on the veranda, as at tick 1435)
 *  below the line `y`, and the coins stay above it. The parts go between the coins (up to depth 16) and the circles
 *  (from depth 17). */
const REVEAL = { from: 1427, to: 1434, y: 3500, depth: 16.1 };
/** The shot of the veranda at tick 1435. `room`: the parts with the matrix of the room, the others have that of Reimu. */
const VERANDA: readonly { char: number; depth: number; clip?: number; at: 'stage' | 'room' | 'reimu' }[] = [
  { char: 305, depth: 1, at: 'stage' },
  { char: 306, depth: 20, clip: 24, at: 'room' }, { char: 307, depth: 23, at: 'room' }, { char: 308, depth: 26, at: 'room' },
  { char: 309, depth: 27, at: 'reimu' }, { char: 310, depth: 30, at: 'reimu' }, { char: 311, depth: 31, at: 'reimu' },
  { char: 312, depth: 32, at: 'reimu' }, { char: 313, depth: 33, at: 'reimu' }, { char: 314, depth: 35, at: 'reimu' },
  { char: 315, depth: 38, at: 'reimu' }, { char: 316, depth: 39, at: 'room' },
];
const VERANDA_AT: Record<'stage' | 'room' | 'reimu', Matrix> = {
  stage: IDENTITY,
  room: { a: 1, b: 0, c: 0, d: 1, tx: 4530, ty: 3613 },
  reimu: { a: 0.8867340087890625, b: 0, c: 0, d: 0.8867340087890625, tx: 4527, ty: 4061 },
};

/** The bath (71 s): a turned panel with a dark gradient and a fog at its foot (path 23). Its corners come into the box:
 *  the gradient grows about the centre of the panel, the fog grows to the sides and down. */
const BATH = { from: 2126, to: 2135, char: 373, fog: 23, centre: [-936, -84] as const, k: 1.5, fogOut: 3000, fogDown: 1500 };
/** The pink panel (71.5 s, character 376) and the black bar at its foot (368): their slanted right edge comes into the
 *  box. Points right of x 1900 twips move out. */
const PINK = { from: 2136, to: 2147, chars: [376, 368], edge: 1900, out: 6000 };
/** The yellow panel of dots behind "YEAH!!" (71.6 s): a ground (path 0) and dots on a grid 63 px wide (path 1). The
 *  ground goes out, and copies of the dots 6 grid steps to each side fill it. Cut dots at the ends of the rows go. */
const DOTS = { from: 2148, to: 2159, char: 379, shift: 7560, full: 164, near: 120 };
/** The shot of "YEAH!!" (71.6 s, Reimu is shape 385). The figure ends in a vertical cut 38 px left of the stage: the view
 *  is a little closer there, with its right edge in place. */
const YEAH = { from: 2148, to: 2159, char: 385, x0: -600 };
const YEAH_W = FULL.x + FULL.width - YEAH.x0, YEAH_H = (YEAH_W * FULL.height) / FULL.width;
const YEAH_VIEW: Box = { x: YEAH.x0, y: (FULL.height - YEAH_H) / 2, width: YEAH_W, height: YEAH_H };
/** The flowers behind the row of Reimus (shape 44, masked by 43): drawn 1.25 times as large about the centre of their
 *  pattern, so that they cover the wider band. */
const FLOWERS = { char: 44, k: 1.25, x: 220, y: 30 };
/** The dots behind Reimu and the dango (105 s, shape 549): 1.12 times as large about their top left corner. */
const HALFTONE = { from: 3147, to: 3250, char: 549, k: 1.12, x: -6385, y: -3220 };
/** The sky of the shrine and the title (24..40 s, shape 187): its gradient on a large area under it. The
 *  bottom of the area is the line of the foot of the sky. */
const HILLS = 187, SHRINE = 188;
const SKY = { from: 700, to: 1216, char: HILLS };
/** The close-up of Reimu before the shrine (28.7..30.5 s): the movie shows no hills there, because the shrine covers
 *  the stage. The hills come in at tick 916 with the matrix `at` and go down by `fall` twips a tick: the mod shows
 *  them before that tick at the place where this motion has them. */
const CLOSEUP = { from: 862, to: 915, at: { a: 0.99, b: 0.1263, c: -0.1263, d: 0.99, tx: 5812, ty: 3537 }, fall: 28.5 };

/** The shot of the money offering (42 s, shape 275): a green ground (path 0) with a slanted grid of dots (path 1). The
 *  ground grows by `out` twips to each side, and more dots of the grid fill it. */
const OFFERING = { char: 275, out: 1200, reach: 560, full: 125 };

/** The stripes that slide in from both sides (60 s, shape 200). Each stripe moves across so that its leading edge is
 *  as far from the centre of the box, in shares of the half width of the box, as in the stage: the stripes close the
 *  box at the tick when they close the stage. */
const STRIPES = { from: 1795, to: 1809, char: 200 };
/** The windows of the panels that slide in and out of the band of Reimus: masks of shape 200 (the shape of the stripes). A window that is all on
 *  one side of the centre of the stage moves out, with the objects above it up to the next window (or the frame of the
 *  band at depth 296), so that its inner edge is as far from the centre in shares of the half width of the box as in
 *  the stage. A panel leaves the box at the tick when it leaves the stage, and comes in when it comes into the stage. */
const BAND_FRAME = 296;

/** Shape `s` (dots) with a wider ground and copies of its dots that fill it. */
function dotted(s: Shape): Shape {
  const g = pathBox(s.paths[0]!.path);
  const ground = mapShape(s, (x, y) => [x <= g.xmin + 200 ? x - 4000 : x >= g.xmax - 200 ? x + 4000 : x, y], (k) => k === 0);
  const dots = subpaths(s.paths[1]!.path).filter((c) => { const b = pathBox(c); return b.xmax - b.xmin > DOTS.full; });
  const at = dots.map((c) => { const b = pathBox(c); return [(b.xmin + b.xmax) / 2, (b.ymin + b.ymax) / 2] as const; });
  // a copy goes where no dot of the pattern is, and only on the wider ground (whose box holds it)
  const copies = [-DOTS.shift, DOTS.shift].flatMap((dx) => dots.flatMap((c, i) => {
    const [x, y] = at[i]!;
    if (x + dx < g.xmin - 4000 || x + dx > g.xmax + 4000) return [];
    if (at.some(([x2, y2]) => Math.hypot(x2 - x - dx, y2 - y) < DOTS.near)) return [];
    return [mapPath(c, (px, py) => [px + dx, py])];
  }));
  return { ...ground, paths: ground.paths.map((p, k) => (k === 1 ? { ...p, path: [...dots, ...copies].flat() } : p)) };
}

/** The ground of the money offering with more ground and dots around it. */
function offering(s: Shape): Shape {
  const g = pathBox(s.paths[0]!.path), o = OFFERING.out;
  const area: Rect = { xmin: g.xmin - o, xmax: g.xmax + o, ymin: g.ymin - o, ymax: g.ymax + o };
  // the grid also takes the place of the dots that the edge of the ground cut
  const dots = subpaths(s.paths[1]!.path).filter((c) => { const b = pathBox(c); return Math.min(b.xmax - b.xmin, b.ymax - b.ymin) >= OFFERING.full; });
  return {
    ...s, bounds: area,
    paths: [{ ...s.paths[0]!, path: rect(area) }, { ...s.paths[1]!, path: [...dots, ...fillGrid(dots, area, OFFERING.reach)].flat() }],
  };
}

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'iosys_d3_nekomiko',
  stage: FULL,
  clip: { ...FULL, width: FULL.width - FULL.x },
  view: (tick) => (tick >= YEAH.from && tick <= YEAH.to ? YEAH_VIEW : FULL),
  load: (define, doc: SwfDoc) => {
    const shape = (id: number) => shapeOf(doc, id, 'nekomiko wide');
    const wides = new Map<number, Wide>();
    for (const c of Object.values(doc.characters)) {
      if (c.kind !== 'shape' || NO_WARP.has(c.id)) continue;
      const { x0, x1 } = EDGES.get(c.id) ?? cutEdges(c);
      if (x0 === null && x1 === null) continue;
      wides.set(c.id, {
        lo: x0 === null ? null : define(wider(c, x0, null)).id,
        hi: x1 === null ? null : define(wider(c, null, x1)).id,
        both: x0 === null || x1 === null ? null : define(wider(c, x0, x1)).id,
        x0, x1,
      });
    }
    const panels = new Map<number, number>();
    for (const id of PANELS) panels.set(id, define(panel(shape(id), PANEL_K)).id);
    panels.set(FLOWERS.char, define(noGuides(shape(FLOWERS.char))).id);

    const out = (edge: number, d: number): Move => (x, y) => [x >= edge ? x + d : x, y];
    const sun = about(SUN[0], SUN[1], RAY_K), shade = about(SUN[0] + RAY_SHADOW[0], SUN[1] + RAY_SHADOW[1], RAY_K);
    // the ground (path 0), the shadow of the rays (path 2) and the rays (path 3)
    const rays = mapShape(shape(AKI.art), (x, y) => (x >= AKI_EDGE ? sun(x, y) : [x, y]), (k) => k === 3);
    const shadows = mapShape(rays, (x, y) => (x >= AKI_EDGE ? shade(x, y) : [x, y]), (k) => k === 2);
    const aki = new Map([
      [AKI.mask, define(mapShape(shape(AKI.mask), out(AKI_EDGE, AKI_OUT))).id],
      [AKI.border, define(mapShape(shape(AKI.border), out(AKI_EDGE, AKI_OUT))).id],
      [AKI.art, define(noGuides(mapShape(shadows, out(AKI_EDGE, AKI_OUT), (k) => k === 0))).id],
    ]);

    const bath = shape(BATH.char);
    const bathWide = new Map([[BATH.char, define(mapShape(
      mapShape(bath, about(BATH.centre[0], BATH.centre[1], BATH.k), (k) => k === 0),
      (x, y) => [x < -4000 ? x - BATH.fogOut : x > 3000 ? x + BATH.fogOut : x, y > 3500 ? y + BATH.fogDown : y], (k) => k === BATH.fog,
    )).id]]);
    const pink = new Map(PINK.chars.map((id) => [id, define(mapShape(shape(id), out(PINK.edge, PINK.out))).id]));
    // the dots and Reimu of the shot of "YEAH!!"
    const yeahShot = new Map([
      [DOTS.char, define(dotted(shape(DOTS.char))).id],
      [YEAH.char, define(extendYeah(shape(YEAH.char))).id],
    ]);

    const stripe = shape(STRIPES.char).bounds;
    const stripeWide = wides.get(STRIPES.char);
    const stripeChars = new Set([STRIPES.char, stripeWide?.lo, stripeWide?.hi, stripeWide?.both].flatMap((id) => (id == null ? [] : [id])));
    const sky = shape(SKY.char);
    const foot = pathBox(sky.paths[0]!.path);
    // the foot of the sky runs from the first point of its path (the right corner) to the second (the lowest corner)
    const edge = sky.paths[0]!.path;
    const fx0 = edge[1]!, fy0 = edge[2]!, fx1 = edge[4]!, fy1 = edge[5]!;
    const slope = (fy1 - fy0) / (fx1 - fx0);
    const far = 20000;
    const skyArea = define<Shape>({
      kind: 'shape', id: 0, fills: [sky.fills[sky.paths[0]!.style]!], lines: [],
      bounds: { xmin: -far, xmax: far, ymin: foot.ymin - far, ymax: fy0 + slope * (-far - fx0) },
      paths: [{ kind: 'fill', style: 0, path: [0, -far, foot.ymin - far, 1, far, foot.ymin - far, 1, far, fy0 + slope * (far - fx0), 1, -far, fy0 + slope * (-far - fx0), 1, -far, foot.ymin - far] }],
    }).id;

    const extraArt = new Map<number, number>([
      [51, define(extendMarisa(shape(51))).id],
      [HILLS, define(extendHills(shape(HILLS))).id],
      [SHRINE, define(extendShrine(shape(SHRINE))).id],
      [OFFERING.char, define(offering(shape(OFFERING.char))).id],
      [306, define(extendBubbleMask(shape(306))).id],
      [307, define(extendVeranda(shape(307))).id],
      [308, define(extendBubbleRim(shape(308))).id],
      [316, define(extendVerandaLight(shape(316))).id],
      [321, define(extendSea(shape(321))).id],
      [555, define(extendDangoReimu(shape(555))).id],
    ]);

    // the next shot under the wipe, below the line: a mask, then the parts at their depths scaled into the free gap
    const at = (depth: number) => REVEAL.depth + depth / 100;
    const below = define(solid([rect({ xmin: FULL.x, xmax: FULL.x + FULL.width, ymin: REVEAL.y, ymax: FULL.height + 400 })], [0, 0, 0, 255])).id;
    const reveal: Instance[] = [
      { ...object({ char: below, depth: at(0) }), clip: at(50) },
      ...VERANDA.map((p) => ({
        ...object({ char: p.char, depth: at(p.depth), matrix: VERANDA_AT[p.at] }), ...(p.clip === undefined ? {} : { clip: at(p.clip) }),
      })),
    ];
    const strip = STRIP.map((p) => ({ ...p, parts: p.parts.map((o) => ({ ...object(o), clip: o.clip })) }));

    const closeupHills = object({ char: extraArt.get(HILLS)!, depth: 5 });

    const changes: { path: number[]; to: number | null; k: number; cx: number | null; even?: [number, number] }[] = [];
    const walk = (n: Instance, m: Matrix, path: number[], tick: number, s: Stretch | undefined) => {
      for (const c of n.children.values()) {
        if (!c.visible) continue;
        const cm = mul(m, c.matrix);
        const w = wides.get(c.char);
        const ch = doc.characters[c.char];
        let to: number | null = null;
        if (w && ch?.kind === 'shape') {
          const force = FORCES.find((x) => tick >= x.from && tick <= x.to && x.chars.has(c.char));
          const lo = force?.side === 'lo' || onEdge(cm, ch.bounds, w.x0), hi = force?.side === 'hi' || onEdge(cm, ch.bounds, w.x1);
          to = lo && hi ? w.both : lo ? w.lo : hi ? w.hi : null;
        }
        if (COVERS.has(c.char) && ch?.kind === 'shape') {
          const b = box(cm, ch.bounds), mid = (b.xmin + b.xmax) / 2, half = (b.xmax - b.xmin) / 2;
          const need = Math.max(mid - FULL.x, FULL.x + FULL.width - mid) / half;
          if (need > 1) {
            const r = ch.bounds;
            changes.push({ path: [...path, c.depth], to: null, k: need, cx: null, even: [(r.xmin + r.xmax) / 2, (r.ymin + r.ymax) / 2] });
          }
        }
        const k = s?.chars.has(c.char) ? s.k : 1;
        if (to !== null || k !== 1) {
          const b = ch?.kind === 'shape' ? ch.bounds : null;
          changes.push({ path: [...path, c.depth], to, k, cx: b ? (b.xmin + b.xmax) / 2 : null });
        }
        if (c.children.size) walk(c, cm, [...path, c.depth], tick, s);
      }
    };
    const inView = (m: Matrix, char: number) => {
      const ch = doc.characters[char];
      const r = ch?.kind === 'shape' ? box(m, ch.bounds) : ch?.kind === 'morph' ? box(m, ch.startBounds) : null;
      const x0 = r ? r.xmin : m.tx - 3000, x1 = r ? r.xmax : m.tx + 3000;
      return x1 > FULL.x && x0 < FULL.x + FULL.width;
    };
    const copies: Instance[] = [];
    const counts = new Map<number, number>();
    return (tick, f) => {
      f.remove({ path: [FRAME] });
      // first, so that the rules below also widen these objects
      if (tick >= REVEAL.from && tick <= REVEAL.to) for (const o of reveal) f.add(o);
      for (const p of strip) {
        const middle = tick >= p.from && tick <= p.to ? f.at([STRIP_MIDDLE.depth]) : undefined;
        if (middle?.char !== STRIP_MIDDLE.char) continue;
        const matrix = { a: p.k, b: 0, c: 0, d: p.k, tx: middle.matrix.tx + p.dx, ty: p.y };
        for (const o of p.parts) f.add({ ...o, matrix });
      }
      f.swap(extraArt);
      if (tick >= CLOSEUP.from && tick <= CLOSEUP.to) {
        // the shot comes out of a darker picture: the hills take the colours of the shrine
        const shrine = [...f.root.children.values()].find((c) => c.char === extraArt.get(SHRINE));
        const ty = CLOSEUP.at.ty - CLOSEUP.fall * (CLOSEUP.to + 1 - tick);
        f.add({ ...closeupHills, matrix: { ...CLOSEUP.at, ty }, cx: shrine?.cx });
      }
      const band = tick >= BAND_TICKS[0]! && tick <= BAND_TICKS[1]!;
      if (band) {
        f.swap(panels);
        f.edit({ under: [], char: panels.get(FLOWERS.char)! }, (o) => { o.matrix = scaled(o.matrix, FLOWERS.k, FLOWERS.x, FLOWERS.y); });
      }
      if (tick >= AKI.from && tick <= AKI.to) f.swap(aki);
      if (tick >= BATH.from && tick <= BATH.to) f.swap(bathWide);
      if (tick >= PINK.from && tick <= PINK.to) f.swap(pink);
      if (tick >= DOTS.from && tick <= DOTS.to) f.swap(yeahShot);
      if (tick >= HALFTONE.from && tick <= HALFTONE.to) {
        f.edit({ under: [], char: HALFTONE.char }, (o) => { o.matrix = scaled(o.matrix, HALFTONE.k, HALFTONE.x, HALFTONE.y); });
      }
      changes.length = 0;
      walk(f.root, IDENTITY, [], tick, STRETCHES.find((x) => tick >= x.from && tick <= x.to));
      for (const { path, to, k, cx, even } of changes) {
        f.edit({ path }, (o) => {
          if (even) { o.matrix = scaled(o.matrix, k, even[0], even[1]); return; }
          if (to !== null) o.char = to;
          if (k === 1 || cx === null) return;
          // wider by k about the centre of the shape, which stays in place
          const m = o.matrix;
          o.matrix = { ...m, a: m.a * k, b: m.b * k, tx: m.tx - (k - 1) * m.a * cx, ty: m.ty - (k - 1) * m.b * cx };
        });
      }
      if (band) {
        const mid = STAGE_W / 2, k = FULL.width / STAGE_W;
        const all = [...f.root.children.values()];
        const windows = all.filter((c) => stripeChars.has(c.char) && c.clip !== undefined).sort((a, b) => a.depth - b.depth);
        windows.forEach((w, i) => {
          const b = box(w.matrix, stripe);
          const dx = (b.xmin > mid ? b.xmin - mid : b.xmax < mid ? b.xmax - mid : 0) * (k - 1);
          if (!dx) return;
          const end = windows[i + 1]?.depth ?? BAND_FRAME;
          for (const c of all) {
            if (c.depth < w.depth || c.depth >= end) continue;
            f.edit({ path: [c.depth] }, (o) => { o.matrix = { ...o.matrix, tx: o.matrix.tx + dx }; });
          }
        });
      }
      // after the walk: a stripe takes its wide copy when its edge leaves the stage, as in the original
      if (tick >= STRIPES.from && tick <= STRIPES.to) {
        const mid = STAGE_W / 2, k = FULL.width / STAGE_W;
        f.edit({ under: [], char: stripeChars }, (o) => {
          const b = box(o.matrix, stripe);
          const lead = Math.abs(b.xmax - mid) < Math.abs(b.xmin - mid) ? b.xmax : b.xmin;
          o.matrix = { ...o.matrix, tx: o.matrix.tx + (lead - mid) * (k - 1) };
        });
      }
      if (tick >= SKY.from && tick <= SKY.to) {
        const skyId = extraArt.get(SKY.char) ?? SKY.char;
        for (const c of f.root.children.values()) {
          if (c.char === skyId) f.add({ ...c, char: skyArea, depth: c.depth - 0.5, key: `${c.key}:sky`, cache: undefined });
        }
      }
      const row = ROWS.find((x) => tick >= x.from && tick <= x.to);
      if (row) {
        copies.length = 0;
        counts.clear();
        if (!row.chars) for (const c of f.root.children.values()) counts.set(c.char, (counts.get(c.char) ?? 0) + 1);
        for (const c of f.root.children.values()) {
          const n = counts.get(c.char) ?? 0;
          if (row.chars ? !row.chars.has(c.char) : n < 8 || n % 8 !== 0) continue;
          for (const dx of [-row.shift, row.shift]) {
            const matrix = { ...c.matrix, tx: c.matrix.tx + dx };
            if (!inView(matrix, c.char)) continue;
            // just under the object, so it keeps its place among the masks and the other objects
            copies.push({ ...c, matrix, depth: c.depth - (dx < 0 ? 0.5 : 0.25), key: `${c.key}:${dx}`, cache: undefined });
          }
        }
        for (const c of copies) f.add(c);
      }
    };
  },
});
