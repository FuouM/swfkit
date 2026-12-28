// Heartful Necromancer in 16:9. The movie draws its picture in a 16:9 band (y 48..336 px) between two black bars, and
// most of its art goes on behind the bars. The mod takes the bars away and shows the whole height of the stage in 16:9
// (683 x 384 px): more picture on all four sides of the band, at one scale in all shots. The box never moves.
// - Plain grounds (`GROUNDS`) go on past their edges in their own colours.
// - Art with a straight cut near the edge of the band goes on past the cut in the direction of its lines (`CUTS`).
// - Rows of grass, earth and flames get a copy at each side (`ROWS`).
// - The parts of single shots that need more are functions of `parts.ts`.
// - The lyric line keeps its place, which is now in the bottom of the picture, and gets edges (sub.ts).
import type { Matrix, Shape, SwfDoc } from '../../src/format/doc';
import { mul } from '../../src/geom';
import { defineMod, object, type Box, type ModFrame } from '../../src/mod';
import type { Instance } from '../../src/play';
import { rect, shapeOf, solid } from '../kit';
import { goOn, noGuides, open, pushOut, roundTop, rowOn, spread, type Side } from './art';
import { bench, corridor, dots, dress, field, hills, room, seats, slope, stocking, sunset, wall, type Field } from './parts';
import { LYRICS, relookShape } from './sub';

const WHO = 'necromancer wide';
/** The stage in px, and the shown box: its height in 16:9, the stage in the middle. */
const STAGE_W = 512, WIDTH = 13654 / 20, SIDE = (WIDTH - STAGE_W) / 2;
const PICTURE: Box = { x: -1707, y: 0, width: 13654, height: 7680 };
/** The bars and the frame round the stage, at this root depth. */
const FRAME = 73;

/** Plain grounds and shades whose edges move far out. `sides`: letters of `Side` (default: all). `paths`: the grounds in
 *  the shape (default: all its paths). */
const GROUNDS: readonly { chars: readonly number[]; sides?: string; paths?: readonly number[] }[] = [
  { chars: [10, 26, 27, 29, 30, 48, 87, 89, 102, 151, 164, 175, 199, 234, 270, 292, 306, 312, 331, 384, 392, 396, 419, 442, 454, 474] },
  { chars: [2] }, // the dark round the forest
  { chars: [9, 22, 25, 28, 50, 51, 426, 227, 229, 232], sides: 'lr' },
  { chars: [187, 405, 414], sides: 'lrb' },
  { chars: [275], sides: 'ltb' }, // the shade at the left of the flowers
  { chars: [340, 378], paths: [0] }, // the sky over the street, its light, its ground
  { chars: [340], sides: 'lrb', paths: [2, 3] },
  { chars: [378], sides: 'lrb', paths: [1, 2, 3] },
  { chars: [381, 424, 467], paths: [0] },
  { chars: [152], paths: [23] },
  { chars: [465], sides: 'lrb', paths: [9] },
];

/** Art that ends in a straight cut at `edge` px (in the space of the shape): it goes on by `by` px. `paths`: the paths
 *  that go on, `not`: those that do not. `straight`: straight out, not in the direction of the lines. */
const CUTS: readonly { chars: readonly number[]; side: Side; edge: number; by: number; paths?: readonly number[]; not?: readonly number[]; straight?: boolean }[] = [
  { chars: [52], side: 'b', edge: 285, by: 60 }, // the chair, the dress and the cable of Satori
  { chars: [54, 56], side: 'b', edge: 286, by: 60 },
  { chars: [128], side: 'l', edge: 32, by: 120 }, // the table
  { chars: [147], side: 'b', edge: 318.5, by: 40 }, // Orin, Yuyuko
  { chars: [152], side: 'b', edge: 306, by: 60, not: [23], straight: true },
  { chars: [225, 226], side: 'l', edge: 3.5, by: 60 }, // the cinema
  { chars: [225, 226], side: 'r', edge: 662, by: 60 },
  { chars: [230, 231], side: 'l', edge: 0.5, by: 60 },
  { chars: [230, 231], side: 'r', edge: 667, by: 60 },
  { chars: [233], side: 'b', edge: 111.5, by: 60, paths: [6, 7, 8, 10] },
  { chars: [271], side: 'b', edge: 119, by: 40 }, // the grass of the flowers
  { chars: [476], side: 'b', edge: 360, by: 300, paths: [8, 9, 10, 11, 26, 27, 28, 29, 30, 31, 32], straight: true }, // the men who run by
  { chars: [476], side: 'b', edge: 132, by: 100, paths: [12, 16, 17, 18], straight: true },
  { chars: [279], side: 'l', edge: 28, by: 120 },
  { chars: [279], side: 'b', edge: 243, by: 60 },
  { chars: [282], side: 'l', edge: 2, by: 300 }, // the slope of Cirno
  { chars: [282], side: 'r', edge: 686, by: 300 },
  { chars: [282], side: 'b', edge: 459, by: 200 },
  { chars: [319], side: 'b', edge: 370.5, by: 60 }, // the field
  { chars: [335], side: 'b', edge: 24.5, by: 60, straight: true },
  { chars: [340], side: 'l', edge: -23, by: 120, paths: [4, 7] }, // the houses
  { chars: [340], side: 'r', edge: 547, by: 120, paths: [4, 7] },
  { chars: [379], side: 't', edge: 6.5, by: 40 }, // the legs
  { chars: [379], side: 't', edge: 36.5, by: 80, paths: [3] },
  { chars: [382], side: 't', edge: 7, by: 40, not: [3], straight: true },
  { chars: [385], side: 'b', edge: 290.5, by: 40 }, // Reimu
  { chars: [421], side: 'b', edge: 431, by: 60 }, // Orin and Utsuho
  { chars: [425], side: 'b', edge: 393, by: 60, straight: true }, // the Aki sisters
  { chars: [427], side: 'b', edge: 395.5, by: 60, straight: true },
  { chars: [436, 439], side: 'l', edge: 15, by: 120, straight: true }, // the sunset: the hill, the trees, Orin and the sisters
  { chars: [436, 439], side: 'r', edge: 540, by: 120, straight: true },
  { chars: [436, 439], side: 'b', edge: 140, by: 60 },
  { chars: [437], side: 'r', edge: 195, by: 120, paths: [0, 1, 4] },
  { chars: [437], side: 'b', edge: 451, by: 60 },
  { chars: [453], side: 'b', edge: 127, by: 60 }, // the thumb of Orin
  { chars: [462], side: 'l', edge: 3, by: 90 }, // the room
  { chars: [462], side: 'r', edge: 530, by: 90 },
  { chars: [462], side: 'b', edge: 346, by: 60 },
  { chars: [465], side: 'l', edge: 8, by: 160, not: [6, 7, 9] }, // the hills at the end, their trees
  { chars: [465], side: 'r', edge: 553, by: 160, not: [6, 7, 9] },
  { chars: [465], side: 'l', edge: 8, by: 160, paths: [6, 7], straight: true },
  { chars: [465], side: 'r', edge: 553, by: 160, paths: [6, 7], straight: true },
];

/** Rows with straight cuts at `x0` and `x1` px: a copy goes on at each side. */
const ROWS: readonly { chars: readonly number[]; x0: number; x1: number; lap?: number }[] = [
  { chars: [178, 180, 181], x0: -589, x1: 257 }, // the graveyard
  { chars: [200, 201, 294], x0: -255, x1: 258 },
  { chars: [271], x0: 6.5, x1: 614 },
  { chars: [314], x0: -5, x1: 525 }, // the field
  { chars: [319], x0: -12, x1: 530 },
  { chars: [335], x0: -271, x1: 271, lap: 0 },
  { chars: [333], x0: -265, x1: 265 },
  { chars: [334], x0: -284, x1: 258 },
  { chars: [398], x0: 1, x1: 1025 }, // the grass, the flames and the sparks of the wheel
  { chars: [397, 409], x0: 4, x1: 910, lap: 0 },
  { chars: [406, 415], x0: 0, x1: 512, lap: 0 },
];

/** The shapes of the field with bushes. */
const FIELDS: readonly (readonly [char: number, field: Field])[] = [[319, { bushes: [4, 5, 6], mid: 258.6 }], [335, { bushes: [0, 1, 2], mid: 0 }]];

/** The rain: lines over an area this wide (px). Copies go on at both sides. */
const RAIN: ReadonlySet<number> = new Set([8, 16, 17, 18]), RAIN_W = 586;

/** The cooking shots: three signs (their ground `char` at depth `at`, their other parts in `depths`) that slide to the
 *  left one after another, one stage width apart. In the wider picture the steps are as much longer. */
const SIGNS: readonly { char: number; at: number; depths: readonly number[] }[] = [
  { char: 102, at: 1, depths: [1, 3, 57] },
  { char: 107, at: 4, depths: [4, 5, 6, 9, 61] },
  { char: 111, at: 10, depths: [10, 11, 12, 15, 62, 63, 65, 66, 68, 69, 70] },
];
const COOKING = { from: 754, to: 868, word: 104, step: 126.9 };

/** Objects that go down in ticks `from`..`to` (px): stickers whose lower edge the bars hid. */
const LOWERED: readonly { from: number; to: number; depths: readonly number[]; dy: number }[] = [
  { from: 754, to: 786, depths: [57], dy: 42 },
  { from: 1316, to: 1333, depths: [30, 32], dy: 14 },
  { from: 1474, to: 1579, depths: [25, 27, 29, 30, 31, 32, 33, 35], dy: 32 },
  { from: 2826, to: 2907, depths: [2, 3, 5, 7], dy: 30 },
];

/** Objects that come in from a side and stop. The movie starts them just outside its stage, which is inside the wide
 *  picture. Their way is `SIDE` px longer: they start at the side of the picture and stop at the same tick and place.
 *  `x0`, `x1`: the first and the last place of the object (px). */
const ENTRIES: readonly { from: number; to: number; depths: readonly number[]; x0: number; x1: number }[] = [
  { from: 2555, to: 2561, depths: [23], x0: -275, x1: -28 }, // Orin and Utsuho at the fire
  { from: 2555, to: 2561, depths: [20, 25], x0: 495.2, x1: 231.2 },
  { from: 2576, to: 2583, depths: [30], x0: -360.9, x1: -70.7 }, // the same, closer
  { from: 2576, to: 2583, depths: [34], x0: -119, x1: 180 },
  { from: 2576, to: 2583, depths: [26, 33], x0: 483.1, x1: 198.1 },
];

/** The camera moves back into the room of Satori. At the first tick the window and Satori are just outside the stage, so
 *  the wide picture would show them at once. Here the camera starts closer by the width of the picture, and it stops at the
 *  same tick and place. `lead`: the object with the scale of the camera, `scale`: its first scale. The two shades between
 *  `depths` stay. */
const ZOOM = { from: 443, to: 455, depths: [43, 61] as const, shade: 50, lead: 43, scale: 3.626 };

/** The corridor (character 476, in a sprite at root depth 6) rushes by from tick `from` in a loop that starts and ends
 *  inside the wide picture. */
const CORRIDOR = { from: 2957, to: 3060, path: [6, 2] as const, char: 476 };

/** The white haze round the picture (character 132) covers the band only: it grows about the middle of the stage. */
const HAZE = { char: 132, k: 1.36 };
/** The guest at the left end of the table (character 130) ends in a cut at her back. Her cut stays at the left edge of
 *  the picture while the camera moves back. */
const GUEST = { depth: 16, char: 130, x: -88 };

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'iosys_d3_necromancer',
  stage: PICTURE,
  load: (define, doc: SwfDoc) => {
    /** The new shapes in place of those of the movie. */
    const drawn = new Map<number, Shape>();
    const redraw = (chars: readonly number[], fn: (s: Shape) => Shape) => {
      for (const id of chars) if (doc.characters[id]) drawn.set(id, fn(drawn.get(id) ?? shapeOf(doc, id, WHO)));
    };
    for (const g of GROUNDS) redraw(g.chars, (s) => open(s, g.sides, g.paths));
    redraw([54], dress);
    redraw([282], slope);
    for (const [id, f] of FIELDS) redraw([id], (s) => field(s, f));
    for (const c of CUTS) redraw(c.chars, (s) => (c.straight ? pushOut : goOn)(s, c.side, c.edge, c.by, (k) => (c.paths?.includes(k) ?? true) && !c.not?.includes(k)));
    redraw([314, 333], noGuides);
    for (const r of ROWS) redraw(r.chars, (s) => rowOn(s, r.x0, r.x1, r.lap));
    // the grounds of the signs that slide in: their left edge comes in with them
    redraw([107, 111], (s) => open(open(s, 'rtb'), 'l', undefined, Math.ceil(SIDE) * 20));
    redraw([268, 285], (s) => spread(s, 3));
    redraw([108], dots);
    redraw([49], room);
    redraw([462], bench);
    redraw([438, 440], sunset);
    redraw([463], stocking);
    redraw([465], hills);
    redraw([123], wall);
    redraw([236], seats);
    redraw([55, 60, 62, 64], (s) => roundTop(s, -15, [327, -40]));
    redraw(LYRICS, (s) => relookShape(s));
    const swaps = new Map([...drawn].map(([id, s]) => [id, define(s).id]));
    const strip = drawn.get(CORRIDOR.char), longer = strip && define(corridor(strip)).id;
    // nothing of the page shows behind the movie
    const black = object({ char: define(solid([rect({ xmin: -40000, xmax: 40000, ymin: -40000, ymax: 40000 })], [0, 0, 0, 255])).id, depth: 0.5 });

    const shift = (f: ModFrame, depth: number, dx: number, dy: number) => {
      f.edit({ path: [depth] }, (c) => { c.matrix = { ...c.matrix, tx: c.matrix.tx + Math.round(dx * 20), ty: c.matrix.ty + Math.round(dy * 20) }; });
    };
    const copy = (f: ModFrame, c: Instance, dx: number, name: string, by: number) => {
      f.add({ ...c, depth: c.depth + by, matrix: { ...c.matrix, tx: c.matrix.tx + Math.round(dx * 20) }, key: `${c.key}:${name}`, cache: undefined });
    };
    return (tick, f) => {
      f.remove({ path: [FRAME] });
      f.swap(swaps);
      f.add(black);
      const all = [...f.root.children.values()];
      for (const c of all) {
        if (!RAIN.has(c.char)) continue;
        copy(f, c, -RAIN_W * c.matrix.a, 'l', -0.1);
        copy(f, c, RAIN_W * c.matrix.a, 'r', 0.1);
      }
      for (const l of LOWERED) if (tick >= l.from && tick <= l.to) for (const d of l.depths) shift(f, d, 0, l.dy);
      for (const e of ENTRIES) {
        if (tick < e.from || tick > e.to) continue;
        for (const d of e.depths) {
          const c = f.at([d]);
          if (c) shift(f, d, (SIDE * (c.matrix.tx / 20 - e.x1)) / Math.abs(e.x0 - e.x1), 0);
        }
      }
      if (tick >= ZOOM.from && tick <= ZOOM.to) {
        const k = 1 + ((WIDTH / STAGE_W - 1) * (f.at([ZOOM.lead])!.matrix.a - 1)) / (ZOOM.scale - 1);
        const about: Matrix = { a: k, b: 0, c: 0, d: k, tx: 5120 * (1 - k), ty: 3840 * (1 - k) };
        for (const c of all) if (c.depth >= ZOOM.depths[0] && c.depth <= ZOOM.depths[1] && c.depth !== ZOOM.shade) f.edit({ path: [c.depth] }, (o) => { o.matrix = mul(about, o.matrix); });
      }
      if (longer !== undefined && tick >= CORRIDOR.from && tick <= CORRIDOR.to) f.edit({ path: CORRIDOR.path }, (c) => { c.char = longer; });
      if (tick >= COOKING.from && tick <= COOKING.to) {
        for (const s of SIGNS) {
          const ground = f.at([s.at]);
          if (ground?.char !== (swaps.get(s.char) ?? s.char) || !ground.matrix.tx) continue;
          const dx = (ground.matrix.tx / 20) * ((WIDTH + 2) / STAGE_W - 1);
          for (const d of s.depths) shift(f, d, dx, 0);
        }
        // the two rows of words: one more word at each end
        const ends = new Map<number, [Instance, Instance]>();
        for (const c of all) {
          if (c.char !== COOKING.word) continue;
          const e = ends.get(c.matrix.ty);
          ends.set(c.matrix.ty, [!e || c.matrix.tx < e[0].matrix.tx ? c : e[0], !e || c.matrix.tx > e[1].matrix.tx ? c : e[1]]);
        }
        for (const [first, last] of ends.values()) {
          copy(f, first, -COOKING.step, 'l', -0.1);
          copy(f, last, COOKING.step, 'r', 0.1);
        }
      }
      f.edit({ under: [], char: HAZE.char }, (c) => {
        const k = HAZE.k, about: Matrix = { a: k, b: 0, c: 0, d: k, tx: 5120 * (1 - k), ty: 3840 * (1 - k) };
        c.matrix = mul(about, c.matrix);
      });
      f.edit({ path: [GUEST.depth], char: GUEST.char }, (c) => { c.matrix = { ...c.matrix, tx: Math.min(c.matrix.tx, GUEST.x * 20) }; });
    };
  },
});
