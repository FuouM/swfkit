// Marisa Stole the Precious Thing in 16:9. The movie draws its whole picture in a 16:9 band of the 4:3 stage
// (480 x 270 px, y 45..315) between two black bars (character 25, root depth 370) and a black frame around the stage
// (character 26, depth 372). The bars cover all art outside the band, so the band is the picture that the authors drew.
// This mod shows the band: no crop, no added strips. The bars also have a dark shadow on the 5 px along each edge of
// the band. It hid some small faults there, which the mod corrects:
// - The flag cards (65..68 s) go on 5 px after they stop, and open a grey strip behind them. Each card gets 7 px longer
//   on that side.
// - The panels of the library and the sky have an inner shadow at their left and right ends, at the edges of the
//   picture. The panels get 6 px wider on each side, so their ends are outside the picture.
// From 68 s the lyric line (depth 371) is in the bottom bar. The mod moves it up into the bottom of the picture and
// gives it the edges of sub.ts. The big words "why why why why don't I miss you a lot, forever?" (84..90 s) reach down to
// the same place: they get a little smaller, so both can be read. Without the line (the `clean` mod) they keep their size.
import type { Matrix } from '../../src/format/doc';
import { mul } from '../../src/geom';
import { defineMod, type Box } from '../../src/mod';
import { relook } from '../sub';
import { LYRIC, LYRICS, SUB } from './sub';

/** The 16:9 band of the stage (twips). */
const BAND: Box = { x: 0, y: 900, width: 9600, height: 5400 };
const BARS = 370, FRAME = 372;
/** The lyric line goes up by this distance (twips): its bottom goes from y 349 px to y 307 px. */
const LIFT = 840;

/** The scale by `k` along one axis that keeps the points at `at` (twips) of that axis. */
const scaleX = (k: number, at: number): Matrix => ({ a: k, b: 0, c: 0, d: 1, tx: at * (1 - k), ty: 0 });
const scaleY = (k: number, at: number): Matrix => ({ a: 1, b: 0, c: 0, d: k, tx: 0, ty: at * (1 - k) });

/** The flag cards (sprites, 480 x 270 px about their centre). A card moves on by at most 5 px (100 twips), so it gets
 *  `MORE` twips longer at its back edge: the front edge, the one that it moves to, stays. */
const MORE = 140;
const HALF_W = BAND.width / 2, HALF_H = BAND.height / 2;
const wider = (front: number) => scaleX(1 + MORE / BAND.width, front), taller = (front: number) => scaleY(1 + MORE / BAND.height, front);
const CARDS = new Map<number, Matrix>([
  [345, taller(HALF_H)], // France, down
  [347, wider(-HALF_W)], // Holland, left
  [350, taller(-HALF_H)], // Tibet, up
  [352, wider(HALF_W)], // Kyoto, right
  [355, taller(HALF_H)], // London, down
  [357, wider(-HALF_W)], // Russian, left
  [359, taller(-HALF_H)], // Orleans, up
]);

/** The inner shadows of the panels: of the library (626, 628, 644) and of the sky (735). The shadow is 100 twips wide.
 *  The picture of the library (625) has a light line at its left end, which the shadow hid: it gets wider too. */
const PANELS = new Set([625, 626, 628, 644, 735]);
const PAST_EDGES = scaleX(1.025, BAND.width / 2);

/** The big words (sprites of one shape each), and their scale about the top left corner of the first word. */
const WORDS = new Set([569, 579, 582, 587, 593]);
const SMALLER = 0.87, CORNER = [440, 2520] as const;
const CLEAR = mul(scaleX(SMALLER, CORNER[0]), scaleY(SMALLER, CORNER[1]));

/** The objects that the mod scales, with and without a lyric line on screen. All are objects of the root. */
const ALWAYS: ReadonlySet<number> = new Set([...CARDS.keys(), ...PANELS]), WITH_LYRIC: ReadonlySet<number> = new Set([...ALWAYS, ...WORDS]);

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'lroom_marisa_stole',
  stage: BAND,
  load: (define, doc) => {
    // the lines of the movie in the look of the English ones (whose shapes the `english` mod has put in already)
    const lines = relook(define, doc, LYRICS, SUB, 0.25);
    return (_tick, f) => {
      f.swap(lines);
      f.remove({ path: [BARS] });
      f.remove({ path: [FRAME] });
      f.edit({ char: f.at([LYRIC]) ? WITH_LYRIC : ALWAYS }, (c) => {
        const longer = CARDS.get(c.char);
        c.matrix = longer ? mul(c.matrix, longer) : mul(PANELS.has(c.char) ? PAST_EDGES : CLEAR, c.matrix);
      });
      f.edit({ path: [LYRIC] }, (c) => {
        c.matrix = { ...c.matrix, ty: c.matrix.ty - LIFT };
      });
    };
  },
});
