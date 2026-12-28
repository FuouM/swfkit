// Miracle∞Hinacle in 16:9. The movie shows a 4:3 picture (512 x 384 px) in a grey frame line on a white stage. The mod
// removes the frame line and the mask of the picture, and shows the height of the picture 683 px wide: the whole picture
// and 85 px more on each side. From 157 s to 182 s a wreath of daisies lies round the picture and on the white margins, and
// figures run and ribbons fly over both: there the mod shows the whole stage height (853 x 480 px), as large as the movie
// has it, and the picture fills the stage. Both boxes begin and end where the movie cuts, and they never move.
// - Most figures are whole outside the mask, so they need nothing. A few that end in a straight cut there go on (`ART`).
// - Backgrounds end some px outside the mask. `ART` changes their shapes once (land.ts): grounds, bands and covers get longer,
//   hills, woods and grass go on as in a mirror, patterns repeat at their own period.
// - The pink frames of two shots keep their borders, and their opening gets wider.
// - The nights with the moon have more stars at the sides (`NIGHTS`).
// - The zodiac has one more ring, the wreath has more flowers on a wider oval, the diamonds of the wipe have one more column on each
//   side.
// - The lyric line stays on its dark bar at the foot of the picture. The bar gets as much wider as the picture, and the line gets a rim.
// - What goes out through the side of the picture goes on to the side of the box, and what comes in starts there (`STRIDES`).
import type { Matrix, MorphShape, PathData, Shape } from '../../src/format/doc';
import { mul } from '../../src/geom';
import { defineMod, object, type Box, type ModFrame } from '../../src/mod';
import type { Instance } from '../../src/play';
import { circle, mapPath, mapShape, rect, solid } from '../kit';
import { mirror, onward, part, repeat, spread, type Art } from './land';
import { relook } from '../sub';
import { BAR, GLYPHS, LINES, LYRIC, rimmed, SUB } from './sub';

/** The middle of the stage and of the picture (twips). */
const CX = 6400, CY = 4800;
/** The 16:9 box of the height of the picture, and the one of the height of the stage (twips). */
// The backgrounds of the movie start at y 965, under its frame line. A box from y 960 on shows a light line at the top.
const PICTURE: Box = { x: CX - 6827, y: 965, width: 13654, height: 7680 };
const STAGE: Box = { x: CX - 8533, y: 0, width: 17066, height: 9600 };
/** What the 16:9 box shows more on each side of the picture (twips). */
const SIDE = (PICTURE.width - 10240) / 2;
/** Farther out than any box (twips). */
const FAR = 12000;

/** The shots with the wreath (ticks): the mod shows the whole stage. */
const WREATH = { from: 4712, to: 5459 };
const inWreath = (tick: number) => tick >= WREATH.from && tick <= WREATH.to;

/** Root depths: the mask of the picture, the texture of paper over all, the grey frame line. */
const MASK = 1, PAPER = 481, FRAME = 484;

/** `a` as a shape for the tools of shapes. */
const only = (f: (s: Shape) => Shape) => (a: Art): Art => (a.kind === 'shape' ? f(a) : a);
/** Hills, woods and grass that go on past the x `left` and `right` of their shape (twips). */
const land = (left: number | null, right: number | null, pick?: (k: number) => boolean) => (a: Art) => mirror(a, left, right, pick);
/** Art `a` with the foot of the paths of `pick`, at y `edge` (twips) or lower, farther down. */
const deeper = (a: Art, edge: number, pick: (k: number) => boolean): Art => spread(a, Infinity, FAR, { down: edge, pick });
/** The hills with a slope of grass (path 1) that goes down to the right: it goes on down there. The other paths are the hills
 *  and the tufts of the grass. */
const slope = (a: Art): Art => mirror(mirror(onward(deeper(a, 3900, (k) => k === 0), null, 5350, FAR, (k) => k === 1), null, 5350, (k) => k === 0), -5250, null);

/** The shrine: the wall, the veranda and the line on the floor go on, over a floor (the colour of path 0) that is under all of it. Right
 *  of the last post there is one more panel of the wall, as at the left: light (path 7) over dark (the colour of path 12). */
function shrine(s: Shape): Shape {
  const wide = onward(onward(s, -6200, null, FAR), null, 5980, FAR, (k) => [1, 3, 6, 19].includes(k)) as Shape;
  const floor = { ...s.paths[0]!, path: rect({ xmin: -6270 - FAR, xmax: 6270 + FAR, ymin: 521, ymax: 4180 }) };
  const panel = (k: number, ymin: number, ymax: number) => ({ ...s.paths[k]!, path: rect({ xmin: 5990, xmax: 5990 + FAR, ymin, ymax }) });
  return { ...wide, paths: [floor, ...wide.paths.slice(0, 13), panel(7, -4139, -1295), panel(12, -1295, 106), ...wide.paths.slice(13)] };
}

/** The outline of the big arrow that wipes the arrows of the ground in, with its tip at x `tip` (twips), as the movie draws it. */
const arrow = (tip: number): PathData => {
  const y = 5000, back = tip + 403 + y - 975;
  return [
    0, tip + 400, -975, 2, tip, -571, tip, 0, 2, tip, 578, tip + 403, 975, 1, back, y, 1, tip + 40000, y, 1, tip + 40000, -y, 1, back, -y, 1, tip + 400, -975,
  ];
};
/** The wipe of the arrow from the side of the box: `from`, `to` are the places of the tip. */
const wipe = (from: number, to: number) => (a: Art): Art => (a.kind !== 'morph' ? a : {
  ...a, startBounds: { xmin: from, xmax: from + 40000, ymin: -5000, ymax: 5000 }, endBounds: { xmin: to, xmax: to + 40000, ymin: -5000, ymax: 5000 },
  paths: [{ kind: 'fill', style: 0, path: arrow(from), end: arrow(to) }] satisfies MorphShape['paths'],
});

/** The art of the backgrounds and how it goes on, by character id. A path has the number that it has in its shape. */
const ART: readonly [ids: readonly number[], make: (a: Art) => Art][] = [
  // the skies, the grounds with one gradient, the bands and lines across, the shades over the picture, the masks of shots
  [[5, 6, 97, 359, 387, 397, 508, 521, 611, 670, 672, 722, 760, 665, 1012, 782, 804], (a) => spread(a, 5000, FAR)],
  [[360, 929], (a) => spread(a, 5000, FAR, { down: 3800 })],
  [[532], (a) => spread(a, 5000, FAR, { down: 3900 })],
  [[927], (a) => spread(a, 7600, FAR, { down: 6400 })],
  // the day and the night: the haze at the foot
  [[396], (a) => spread(a, 5000, FAR, { pick: (k) => k === 2 })],
  // the curtain
  [[3], land(-5110, 5110)],
  // the shrine
  [[163], only(shrine)],
  [[167], (a) => onward(a, -6200, null, FAR)],
  // the shrine from afar: the wood and the stone go on to the right, the gate post in front goes on to the left
  [[472], only((s) => {
    const far = mapShape(s, (x, y) => [x >= 3600 ? x + FAR : x < -7000 ? x - FAR : x, y], (k) => [0, 1, 28, 30].includes(k));
    return mirror(far, null, 4370, (k) => k >= 2 && k <= 4) as Shape;
  })],
  // the torii: the sky, the woods and the grass, which also goes on under the sides of the way
  [[478], (a) => mirror(deeper(a, 11400, (k) => k === 4), -21150, 21150, (k) => k === 0 || (k >= 2 && k <= 4))],
  // the field of daisies, and the big daisies that wipe it away
  [[354], land(-5200, 5190, (k) => k !== 1)],
  [[358, 381, 382], land(-5000, 5000)],
  // hills by night and by day
  [[523, 612, 671], slope],
  // the hills, the slope and the tufts while the night becomes day
  [[667], (a) => mirror(deeper(a, 3900, () => true), -5250, 5350)],
  [[668], (a) => mirror(onward(a, null, 5350, FAR), -5250, null)],
  [[669], land(-5250, null)],
  [[533], (a) => mirror(deeper(a, 3800, (k) => k === 1), -5250, 6830)],
  [[673], land(-5310, 5350)],
  [[723, 740, 765], land(-5250, 5290)],
  [[928], land(-7680, 8145)],
  [[938], land(-5310, 6830)],
  // the hills with the tree: the shade of the tree and its branch on the right go on too
  [[748], (a) => mirror(onward(a, null, 5040, FAR, (k) => k === 3 || k === 5 || k === 6), -5250, 5290, (k) => k < 3)],
  // the back of Marisa at the left
  [[726], (a) => onward(a, -3430, null, 1400)],
  // Hina, who points at Marisa: her body ends in a level cut while the shot is still close to them
  [[720], only((s) => mapShape(s, (x, y) => [x, y > 5700 ? y + 6000 : y], (k) => k >= 2 && k <= 4))],
  // the stripes of the floors and the dots
  [[439, 466, 509, 517, 519, 520], (a) => repeat(a, 19600)],
  [[361], (a) => repeat(a, 11400)],
  // the arrow
  [[436], wipe(6900, -9000)],
  [[959], wipe(8600, -10800)],
  [[465], only((s) => ({ ...solid([rect({ xmin: -FAR, xmax: FAR, ymin: -6000, ymax: 6000 })], [0, 0, 0, 255]), id: s.id }))],
  // the pink frames: their border, their swirls
  [[258, 260], (a) => spread(a, 3000, SIDE)],
  [[259], (a) => part(a, SIDE)],
  // the ribbons that fly out of the wreath, and their masks
  [[983], (a) => onward(a, -3260, null, 3000)],
  [[985], (a) => onward(a, -3440, null, 3000)],
  [[986], only((s) => mapShape(s, (x, y) => [x < -3400 ? x - 4000 : x, y]))],
  [[989], only((s) => mapShape(s, (x, y) => [x < -3200 ? x - 4000 : x, y]))],
  [[977], only((s) => mapShape(s, (x, y) => [x < 0 ? x - 6000 : x > 12000 ? x + 6000 : x, y]))],
  // the lyric line gets a rim, the bar under it gets wider
  [LINES, only(rimmed)],
  [[BAR], (a) => spread(a, 4000, SIDE)],
];

/** Objects that go out through the side of the picture or come in through it, and stop or start just outside it: their way
 *  from (or to) x `x0` (px, in their parent) is `k` times as long, so that it ends outside the box. `depths`: a group that moves
 *  as the object at the last of them does. */
interface Stride { from: number; to: number; under: readonly number[]; depths: readonly [number, number]; x0: number; k: number }
const STRIDES: readonly Stride[] = [
  // the dolls carry the offering box away
  { from: 632, to: 777, under: [40], depths: [14, 93], x0: 80, k: 1.35 },
  // Hina pushes Reimu out of the picture
  { from: 1621, to: 1632, under: [], depths: [126, 126], x0: 302, k: 1.42 },
  // Hina slides out of the wreath
  { from: 5084, to: 5094, under: [], depths: [27, 27], x0: 437, k: 1.35 },
  // Hina runs into the wreath, and out of it
  { from: 5099, to: 5105, under: [], depths: [48, 48], x0: 309, k: 1.95 },
  { from: 5106, to: 5108, under: [], depths: [7, 7], x0: 309, k: 1.95 },
  { from: 5320, to: 5356, under: [], depths: [564, 564], x0: 319, k: 1.27 },
];

/** The shot in the first pink frame has the offering box with the dolls outside the picture (root depths): it goes. */
const BOX_GONE = { from: 778, to: 1033, depths: [16, 95] as const };

/** The disc of yin and yang that rolls over the cut (root depth): it covers the seam of the two shots, so it is as much larger as the
 *  box is wider. */
const DISC = { from: 1301, to: 1310, depth: 87, k: 1.36 };

/** The striped bars that close over the picture (character id): they close over the box. */
const BLINDS = 507, BLINDS_K = 1.38;

/** The diamonds of the wipe (character id), the distance of two columns (twips) and the white ones (character ids). The outer columns are
 *  pink: beside them the wide picture has one more white column on each side. */
const DIAMONDS = 162, COLUMN = 2400;
const WHITE_ONES = { from: 153, to: 160 };

/** A ring of the zodiac (character id). The rings lie in each other, each a smaller copy of the one round it, and turn in turns to
 *  the left and to the right. */
const RING = 94;

/** The daisies of the wreath: a still one while the wreath grows, one a tick, and one that sways. The movie has 16 on an oval of 271 x 192 px;
 *  20 have the same distance on the oval of the box. The three at the foot (`FOOT`) lie over the ribbons and the figures. */
const DAISIES: ReadonlySet<number> = new Set([925, 936]);
const OVAL = { rx: 271 * 20 + (STAGE.width - 12800) / 2, ry: 192 * 20, n: 20 };
const FOOT = [9, 10, 11];

/** Figures in the wreath that end in a level cut, which the mask of the picture hid: the lower half of the oval cuts them, under the
 *  daisies. The root depths of the first and the last of them. */
const BUSTS: readonly { from: number; to: number; depths: readonly [number, number] }[] = [
  // Hina at night
  { from: 4991, to: 5094, depths: [27, 27] },
  // Marisa and Reimu
  { from: 5265, to: 5459, depths: [32, 49] },
];

/** The places of the daisies, clockwise from the top, at even distances: a daisy points out of the oval. */
function wreath(): Matrix[] {
  const { rx, ry, n } = OVAL, STEPS = 3600;
  const at = (i: number) => { const a = (i / STEPS) * 2 * Math.PI; return [rx * Math.sin(a), -ry * Math.cos(a)] as const; };
  const sum = [0];
  for (let i = 1; i <= STEPS; i++) {
    const [x0, y0] = at(i - 1), [x1, y1] = at(i);
    sum.push(sum[i - 1]! + Math.hypot(x1 - x0, y1 - y0));
  }
  return Array.from({ length: n }, (_, k) => {
    const [x, y] = at(sum.findIndex((s) => s >= (k / n) * sum[STEPS]!));
    const nx = x / rx ** 2, ny = y / ry ** 2, l = Math.hypot(nx, ny), cos = -ny / l, sin = nx / l;
    return { a: cos, b: sin, c: -sin, d: cos, tx: Math.round(CX + x), ty: Math.round(CY + y) };
  });
}

/** More stars for the sides of the two shots of the night with the moon. The movie has the same stars in both. Each new one is a copy of the
 *  star at root depth `of`, so it twinkles, moves and goes with the others: `dx`, `dy` is its place from that star (px), `k` its scale (one of
 *  the scales of the movie). */
interface Star { dx: number; dy: number; k: number }
const SIDE_STARS: readonly Star[] = [
  { dx: -221, dy: 14, k: 0.46 }, { dx: -197, dy: -32, k: 0.3 }, { dx: 377, dy: 18, k: 0.4 }, { dx: 411, dy: -26, k: 0.48 },
];
const NIGHTS: readonly { from: number; to: number; of: number; stars: readonly Star[] }[] = [
  // the view comes down from above: more stars pass there
  {
    from: 2205, to: 2395, of: 391,
    stars: [...SIDE_STARS, { dx: -238, dy: -95, k: 0.3 }, { dx: -209, dy: -150, k: 0.48 }, { dx: 369, dy: -108, k: 0.3 }, { dx: 402, dy: -165, k: 0.46 }],
  },
  { from: 2936, to: 3116, of: 4, stars: SIDE_STARS },
];

/** The scale by `k` about the point (`x`, `y`). */
const about = (kx: number, ky: number, x: number, y: number): Matrix => ({ a: kx, b: 0, c: 0, d: ky, tx: x * (1 - kx), ty: y * (1 - ky) });
/** The clip of the lyric line in the shots with the wreath: it has the place and the size on the screen that it has in the others. */
const LYRIC_STAGE: Matrix = {
  a: STAGE.width / PICTURE.width, b: 0, c: 0, d: STAGE.height / PICTURE.height,
  tx: STAGE.x - (PICTURE.x * STAGE.width) / PICTURE.width, ty: STAGE.y - (PICTURE.y * STAGE.height) / PICTURE.height,
};
/** The texture of paper covers the box. */
const PAPER_K = about(STAGE.width / 12800, STAGE.width / 12800, CX, CY);

/** A copy of root object `c` as another object of the root. */
const copyOf = (c: Instance, key: string, more: Partial<Instance>): Instance => ({ ...c, ...more, key: `${c.key}:${key}`, cache: undefined, dirty: undefined, was: undefined });

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'iosys_d4_hinacle',
  stage: PICTURE,
  clip: STAGE,
  view: (tick) => (inWreath(tick) ? STAGE : PICTURE),
  load: (define, doc, replace) => {
    for (const [ids, make] of ART) {
      for (const id of ids) {
        const a = doc.characters[id];
        if (a?.kind === 'shape' || a?.kind === 'morph') replace(id, make(a));
      }
    }
    const glyphs = relook(define, doc, GLYPHS, SUB, 0);
    const places = wreath();
    // the parts of the box beside the outer columns of diamonds
    const beside = [-1, 1].map((side) => ({
      side, char: define(solid([rect(side < 0 ? { xmin: -FAR, xmax: 400, ymin: 0, ymax: 9600 } : { xmin: 12400, xmax: 12800 + FAR, ymin: 0, ymax: 9600 })], [0, 0, 0, 255])).id,
    }));

    // the oval of the wreath, with all that is above its middle
    const half: PathData = mapPath(circle(0, 0, 10000), (x, y) => [CX + (x / 10000) * OVAL.rx, CY + Math.max(0, (y / 10000) * OVAL.ry)]);
    const oval = define(solid([rect({ xmin: -FAR, xmax: 12800 + FAR, ymin: -FAR, ymax: CY }), half], [0, 0, 0, 255])).id;
    const busts = BUSTS.map((b) => ({ ...b, mask: { ...object({ char: oval, depth: b.depths[0] - 0.5 }), clip: b.depths[1] + 0.5 } }));

    const diamonds = (f: ModFrame, c: Instance) => beside.forEach(({ side, char }, i) => {
      const depth = c.depth - 0.4 + i * 0.2;
      const children = new Map([...c.children].filter(([, o]) => o.char >= WHITE_ONES.from && o.char <= WHITE_ONES.to));
      f.add({ ...object({ char, depth: depth - 0.1 }), clip: depth });
      f.add(copyOf(c, `side${side}`, { depth, children, matrix: { ...c.matrix, tx: c.matrix.tx + side * COLUMN } }));
    });
    const daisies = (tick: number, f: ModFrame, flowers: readonly Instance[]) => {
      const one = flowers[0]!;
      f.remove({ under: [], char: DAISIES });
      const shown = one.char === 925 ? tick - WREATH.from + 1 : OVAL.n;
      places.forEach((matrix, i) => {
        if (i >= shown) return;
        const foot = FOOT.indexOf(i);
        f.add(copyOf(one, `daisy${i}`, { matrix, depth: foot < 0 ? 485.5 + i / 100 : 558 + foot }));
      });
    };
    return (tick, f) => {
      f.swap(glyphs);
      f.remove({ path: [MASK] });
      f.remove({ path: [FRAME] });
      f.edit({ path: [PAPER] }, (c) => { c.matrix = mul(PAPER_K, c.matrix); });
      if (inWreath(tick)) f.edit({ path: [LYRIC] }, (c) => { c.matrix = mul(LYRIC_STAGE, c.matrix); });

      for (const s of STRIDES) {
        if (tick < s.from || tick > s.to) continue;
        const lead = f.at([...s.under, s.depths[1]]);
        if (!lead) continue;
        const dx = Math.round((lead.matrix.tx - s.x0 * 20) * (s.k - 1));
        for (const d of [...f.at(s.under)!.children.keys()]) {
          if (d >= s.depths[0] && d <= s.depths[1]) f.edit({ path: [...s.under, d] }, (c) => { c.matrix = { ...c.matrix, tx: c.matrix.tx + dx }; });
        }
      }
      const gone = tick >= BOX_GONE.from && tick <= BOX_GONE.to;
      const rings: Instance[] = [], flowers: Instance[] = [];
      // a list of its own: the edits add objects
      for (const c of [...f.root.children.values()]) {
        if (c.char === RING) rings.push(c);
        else if (DAISIES.has(c.char)) flowers.push(c);
        else if (c.char === DIAMONDS) diamonds(f, c);
        else if (c.char === BLINDS) f.edit({ path: [c.depth] }, (o) => { o.matrix = mul(about(BLINDS_K, 1, CX, CY), o.matrix); });
        else if (gone && c.depth >= BOX_GONE.depths[0] && c.depth <= BOX_GONE.depths[1]) f.remove({ path: [c.depth] });
      }
      if (tick >= DISC.from && tick <= DISC.to) f.edit({ path: [DISC.depth] }, (c) => { c.matrix = { ...c.matrix, a: c.matrix.a * DISC.k, d: c.matrix.d * DISC.k }; });
      if (rings.length > 1) {
        rings.sort((a, b) => a.depth - b.depth);
        const [outer, inner] = [rings[0]!, rings[1]!];
        // the ring outside the first turns as the second does, and is as much larger than the first as the first is than the second
        const size = (m: Matrix) => Math.hypot(m.a, m.b), k = (size(outer.matrix) / size(inner.matrix)) ** 2, m = inner.matrix;
        f.add(copyOf(inner, 'outer', { depth: outer.depth - 0.5, matrix: { ...m, a: m.a * k, b: m.b * k, c: m.c * k, d: m.d * k } }));
      }
      for (const n of NIGHTS) {
        const star = tick >= n.from && tick <= n.to ? f.at([n.of]) : undefined;
        if (!star) continue;
        const m = star.matrix;
        n.stars.forEach(({ dx, dy, k }, i) => f.add(copyOf(star, `side${i}`, {
          depth: star.depth + 0.1 + i / 100, matrix: { ...m, a: k, d: k, tx: m.tx + dx * 20, ty: m.ty + dy * 20 },
        })));
      }
      for (const b of busts) if (tick >= b.from && tick <= b.to) f.add(b.mask);
      if (flowers.length) daisies(tick, f, flowers);
    };
  },
});
