// Chirumiru in 16:9. The mod extends the picture; it never crops or zooms. The movie draws its picture in a 16:9 band
// of the 4:3 stage (y 48..336 px) between black bars; the lower bar holds the lyric line. The mod shows more than the
// band, and all of the band shows in each shot. The movie composes a shot in the band, so the picture goes past the
// band above and below by the same amount where the movie has art there (683 x 384 px, the whole stage height). Many
// figures end in a straight cut just under the band: those shots show the stage from its top to 338 px. Where the art
// stops at the band, all of the extra room is above it. `FRAMES` holds the box of each shot.
// - The bars and the black frame round the stage go.
// - Background shapes that reach the edges of the band grow to the edges of the picture: a shape that reaches both
//   edges of an axis maps onto the picture on that axis, a shape that reaches one edge grows from its other end.
// - Art does not stretch. Words, figures and objects keep their form; walls of words, painted grounds and pictures
//   grow evenly; rays and stripes grow about their centre; frames grow at their outer edges.
// - Things that the bars hid stay hidden: a mask outside the band clips all away, a thing that leaves at a side goes
//   on out of the picture.
// - The lyric line (and the other texts of the lower bar) moves up into the bottom of the picture, with an outline.
// - Title shots (the logo, the credits, the title, the words of "Vitamin C") stay centred in the picture.
// - `SHOTS` holds the fixes of single shots (copies of pattern rows, a stretch that a box test cannot find).
// - The end card uses the whole 4:3 stage: there the picture is the stage height, widened to 16:9.
import type { DrawPath, Filter, LineStyle, Matrix, PathData, Rect, Rgba, Shape } from '../../src/format/doc';
import { IDENTITY } from '../../src/format/reader';
import { box, homMul, invert, mul } from '../../src/geom';
import { defineMod, object, type Box } from '../../src/mod';
import type { Instance } from '../../src/play';
import { glow, mapPath, mapShape, pathBox, rect, shapeOf, solid, subpaths, subset, widen } from '../kit';
import { oneLine, relook } from '../sub';
import { moreStripes, redraw, ribbon, wholeReimu, zoomed, type Redraw } from './art';
import { LYRICS, lyricDepth, SUB } from './sub';

const STAGE_W = 10240;
/** The shown box of most ticks (twips): 683 x 384 px, the stage centred across, the bottom of the band at the bottom. */
const PICTURE: Box = { x: -1707, y: -960, width: 13654, height: 7680 };
/** The shown box of the end card: the stage height, widened to 16:9. */
const CARD: Box = { x: -1707, y: 0, width: 13654, height: 7680 };
/** The 16:9 box from `top` to `bottom` (px of the stage), centred across. */
const span = (top: number, bottom: number): Box => {
  const height = (bottom - top) * 20, width = (height * 16) / 9;
  return { x: STAGE_W / 2 - width / 2, y: top * 20, width, height };
};
/** The renderers clip to all boxes. */
const CLIP: Box = { x: -3220, y: -1700, width: 16680, height: 9380 };
const END_CARD = 3681;
/** The stage from its top to 338 px, 16:9: for figures that end in a straight cut a few px under the band. */
const BUST: Box = { x: -896, y: 0, width: 12032, height: 6768 };
/** The shots that do not show `PICTURE`. The movie composes each shot in the band, so a box that goes past the band only
 *  above it puts the figures too low. Under the band the movie has more art than it shows: the figures, grounds and
 *  scenery of many shots go on down to the bottom of the stage. These shots show `CARD`, whose middle is the middle of
 *  the band. Where the art ends sooner, the box ends there. Each box holds the whole band. The box never moves: the only camera
 *  is that of the movie. It changes only where the movie cuts, so shots that wipe or fade into each other show the same
 *  box. A figure that is higher than the stage (its hat, card or flower) has a box from just above it (`span`) down to
 *  the end of its art: with no more room above it than it needs, it does not sit low behind the lyric line. */
const FRAMES: readonly { from: number; to: number; box: Box }[] = [
  { from: 60, to: 95, box: CARD }, // Cirno with ENERGY
  { from: 140, to: 493, box: BUST }, // the logo that fades into the 9s, Cirno and the 9s
  { from: 815, to: 1433, box: CARD }, // the chorus, Mystia in front, the fan of Yuyuko, Sakuya with her knife
  { from: 1434, to: 1455, box: { ...PICTURE, y: -600 } }, // the legs of Sakuya, down to her shoes
  { from: 1479, to: 1532, box: BUST }, // the roses
  { from: 1554, to: 1613, box: CARD }, // Reimu and Cirno over the lake
  { from: 1614, to: 1691, box: BUST }, // Patchouli, the brain of Cirno
  { from: 1692, to: 1731, box: span(-85, 338) }, // Cirno holds her card up high, Reimu and Marisa come in, the lake
  { from: 1732, to: 1772, box: CARD }, // Cirno down in the spotlight, Marisa and Reimu
  { from: 1824, to: 1851, box: CARD }, // Cirno among the 9s
  { from: 1914, to: 1933, box: CARD }, // done
  { from: 1934, to: 2032, box: BUST }, // the old picture, the curtain, the room
  { from: 2074, to: 2093, box: CARD }, // the shopping host
  // the rankings, the page of the game screen, Utsuho, Cirno in the spotlight, her face, the test paper, Cirno with horns, the night with the fence, the sunrise
  { from: 2094, to: 2731, box: CARD },
  { from: 2800, to: 2811, box: CARD }, // the face of Cirno
  { from: 2856, to: 2891, box: CARD }, // Cirno with ENERGY
  { from: 2936, to: 2972, box: CARD }, // Marisa, Cirno and Rinnosuke
  { from: 2973, to: 3530, box: CARD }, // the chorus, Mystia in front, Yuka
  { from: 3531, to: 3551, box: span(-72, 384) }, // the face of Yuka
  { from: 3552, to: 3612, box: BUST }, // Sakuya and Cirno, the slap
  { from: 3636, to: 3680, box: CARD }, // all of them
  { from: END_CARD, to: Infinity, box: CARD },
];
/** Figures that end in a straight cut under the band, in shots that show `CARD`: whole figures and scenery are there
 *  too, and those stay where the movie has them, in the middle of the picture. In ticks `from`..`to` the root objects
 *  of `chars` and those at the depths `depths` (texts: the `english` mod has other characters there) go down by `dy` px,
 *  so that the cut and the outline round it stay under the picture, also at the ticks when the figures move up. `dx`:
 *  they go across too (px), so that a cut at their side stays outside the picture. */
const LOWERED: readonly { from: number; to: number; chars: ReadonlySet<number>; depths?: readonly [number, number]; dy: number; dx?: number }[] = [
  // the chorus: the four with Mystia (twice), Cirno who drinks, the five who level up, Yuka
  ...[[815, 1410], [2973, 3530]].map(([from, to]) => ({
    from: from!, to: to!, dy: 46,
    chars: new Set([194, 196, 198, 200, 201, 203, 215, 217, 219, 221, 223, 226, 228, 230, 232, 241, 242, 243, 244, 245, 771]),
  })),
  { from: 1411, to: 1433, chars: new Set([255]), dy: 46 }, // Sakuya with her knife
  { from: 1752, to: 1772, chars: new Set([416, 417]), dy: 46 }, // Reimu and Marisa
  { from: 2094, to: 2332, chars: new Set([494, 517, 526, 536]), dy: 46 }, // Eirin, Cirno at the game screen, Utsuho and Cirno
  { from: 2401, to: 2474, chars: new Set([549, 550, 559, 560, 562, 563]), dy: 40, dx: -72 }, // the face of Cirno
  { from: 2511, to: 2568, chars: new Set([665, 678]), dy: 20 }, // Cirno with horns
  // the night: Kaguya with the box of the dialogue and its text, then the two in front, the box, its text and Cirno
  { from: 2557, to: 2592, chars: new Set([683, 684]), depths: [159, 159], dy: 46 },
  { from: 2593, to: 2648, chars: new Set([712]), depths: [154, 173], dy: 46 },
];
/** What comes in from outside the band and starts just past its edge, so the wide picture would show it at once: at the
 *  first tick the root objects `depths` start `by` px further out, and they stop at the same tick and place as in the
 *  movie. `axis`: the way they move, `at0` and `at1`: the first and the last place of the first of them (px). */
export const ENTRIES: readonly { from: number; to: number; depths: readonly number[]; axis: 'tx' | 'ty'; at0: number; at1: number; by: number }[] = [
  { from: 1655, to: 1663, depths: [169, 170, 171], axis: 'tx', at0: -131.55, at1: 256.45, by: -52 }, // the brain of Cirno with its words
  { from: 1973, to: 1982, depths: [130], axis: 'ty', at0: -96, at1: 192, by: -54 }, // the curtain
];
/** The box that tick `tick` shows. */
export function boxAt(tick: number): Box {
  return FRAMES.find((o) => tick >= o.from && tick <= o.to)?.box ?? PICTURE;
}
/** The characters of the black bars and of the black frame round the stage. */
const BARS = new Set([3, 7, 8]);
/** The picture band of the movie (twips) less 6 px: a shape that passes an edge of it reaches that edge of the band. */
const TOL = 120;
const BAND: Rect = { xmin: TOL, xmax: 10240 - TOL, ymin: 960 + TOL, ymax: 6720 - TOL };
/** A shift (twips) that takes a mask far out of the picture, so it clips all away. */
const FAR = 200000;
/** How far (twips) a shape grows past the edges of the picture. */
const OVER = 200;
const BAND_TOP = 960;
const BAND_HEIGHT = 5760;
/** A text whose top is below this line (twips) is in the lower bar. */
const BAR_TOP = 6600;
/** How far the texts of the lower bar move up (twips): into the bottom of the picture, or to its top. */
const LIFT = 800;
const LIFT_TOP = 7600;
/** The widest width (px) of an English lyric line that the band has on two lines: here it is one line. */
const SUB_WIDTH = 640;
/** The least gap (twips) under the lyric line. */
const SUB_MARGIN = 130;
/** The outline of a text drawn `k` times as large. */
const outlines = new Map<number, Filter[]>();
const outline = (k: number): Filter[] => {
  let o = outlines.get(k);
  if (!o) outlines.set(k, o = [glow([0, 0, 0, 255], 4 * k, 10)]);
  return o;
};
/** A shape with more contours is art (words, figures, objects): it never grows, unless a set below names it. */
const PLAIN = 4;
/** Walls of words that pass both side edges of the band but end inside the picture (the camera cut them at the stage
 *  edges): they grow evenly to cover the picture across. */
const WALLS = new Set([11]);
/** Grounds with art on them (stars, clouds) that cover the band: they grow evenly (by the larger stretch of the two
 *  axes), so the art keeps its form. */
const GROUNDS = new Set([234, 293, 430, 489, 730]);
/** Art that may stretch like a plain box: a curtain (its folds hang down, a wider or longer fold looks the same), the
 *  blast of ice that fills the picture at 120 s. */
const STRETCH = new Set([465, 801, 802]);
/** Plain shapes that never grow: the screen of the television (it spans the band, but the bezel round it shows), the red ring
 *  that turns round Reimu at 52 s. */
const KEEP = new Set([334, 472]);
/** Bursts of rays from a centre and the room with the sliding doors: on each axis they grow about their centre to cover
 *  the picture on the sides where they pass the edges of the band (rays stay rays). */
const BURSTS = new Set([107, 108, 109, 110, 470]);
/** The upright stripes (47.0, 56.4 and 83.7 s): four shapes that take turns. Two of them stop 21 px from the stage
 *  edges, and some stripes start inside the band. The stripes keep their place and width, go on at the sides at the
 *  period of the stage (`period`, twips), and are `k` times as long. */
const STRIPES = { chars: [247, 248, 249, 250], period: 10240, k: 2 };
/** The violet glow across the picture behind the eyes of Yuka (117.7 s): a box of the size of the band (a morph and a
 *  shape) with a gradient, black at its top and bottom. Its edges go out to `to` (twips) and the gradient stays (its
 *  black goes on), so the glow stays at the height of her eyes. */
const GLOW = { morph: 772, shape: 784, to: { xmin: -3400, xmax: 13640, ymin: -2000, ymax: 7900 } };
/** The scenery that figures stand in front of: the lake (51.8 and 57.3 s) and the night with the moon (85.4 s). It is
 *  `k` times larger about `at` (twips of the shape: the shore, the hills), so the horizon keeps its height behind the
 *  figures, and the sky goes up to `top`. The moon (its glow is path 1, its disc a wide contour of path 2) stays as it
 *  is: it shines behind the head of Kaguya. */
const SCENERY: readonly { char: number; k: number; at: [number, number]; top: number; keep?: (path: number, width: number) => boolean }[] = [
  { char: 325, k: 1.46, at: [0, 140], top: -9000 },
  { char: 680, k: 1.4, at: [0, 1000], top: -9000, keep: (path, width) => path === 1 || (path === 2 && width > 400) },
];
/** Sprites of things that sweep across the stage from edge to edge (the streaks of the credits): they grow across by
 *  the factor about their registration point, so they come in and go out past the sides of the picture. */
const SWEEPS = new Map([[126, 1.35]]);
/** The spell card banners: they sit at the top right of the band (they come in from the bottom). They keep their
 *  place at the right edge of the picture, and their height maps from the band onto the picture. */
const BANNERS = new Set([302, 346, 395, 405]);
/** The shots that the movie centres in the band, with nothing cut at its bottom edge (titles, words, a can, a menu).
 *  The picture shows more above the band than below it, so the objects of these shots (root depths `lo`..`hi`) move
 *  up by `centre` after they grow. Then they are centred in the picture. Boxes of one colour that fill the band
 *  (`BOXES`) stay: they cover the picture. */
const CENTRED: readonly { from: number; to: number; depths: readonly [number, number] }[] = [
  // the wall of CHIRUMIRU CIRNO with the arm of Cirno, then with the can
  { from: 16, to: 59, depths: [5, 6] },
  { from: 96, to: 139, depths: [5, 6] },
  // "Presented by Conagusuri" over rays
  { from: 140, to: 214, depths: [3, 5] },
  // the credits and the title over rays
  { from: 494, to: 814, depths: [125, 150] },
  // Cirno down in the spotlight, with the menu of the game
  { from: 1456, to: 1478, depths: [126, 148] },
  // the game screen in its frame
  { from: 1533, to: 1553, depths: [127, 162] },
  // "Fe", "Mineral", "Vitamin C", "The strongest"
  { from: 1773, to: 1823, depths: [126, 133] },
  // Cirno, Mokou and the bucket
  { from: 1852, to: 1913, depths: [139, 161] },
  // the television shopping: its card, then the can
  { from: 2033, to: 2053, depths: [125, 125] },
  { from: 2054, to: 2073, depths: [125, 128] },
  // the wall and the can again
  { from: 2812, to: 2855, depths: [127, 128] },
  { from: 2892, to: 2935, depths: [127, 128] },
  // Cirno down in the spotlight again
  { from: 3613, to: 3635, depths: [127, 149] },
];
const BOXES = new Set([1, 427]);
/** Words in the middle of the band, over a ground that covers the picture: only the words move up by `centre` ("FIGHT!!"
 *  over the roses, "THE END" on the curtain). */
const WORDS: readonly { from: number; to: number; path: number[] }[] = [
  { from: 1522, to: 1532, path: [188] },
  { from: 1973, to: 2012, path: [130, 2] },
];
/** The night behind the fan of Yuyuko (shape 234, at depth 3 of sprite 185): it comes up from below and zooms out
 *  (44.2..45.4 s), and its top stops at y 41 px, inside the picture. For the whole shot it grows evenly about the
 *  middle of its bottom edge, and its top goes from where the movie has it (`top0`, 132 px) to `top1` above the
 *  picture as the top of the movie goes to `end` (41 px). It is also always as wide as the picture. Its clouds end a
 *  little above its bottom, inside the picture: they go down to the bottom (`clouds`, twips of the shape). Twips. */
const RISE = { from: 1326, to: 1410, path: [185, 3], char: 234, top0: 2640, end: 820, top1: -300, clouds: [2920, 3000] as Move };
/** The root depth of the note under the picture ("this work is fiction"), and the ticks when the original shows it
 *  (later pictures cover it). */
const NOTE = 123;
const NOTE_TICKS = [304, 493];
/** The note goes to the lower left corner of the picture (px from the edges). */
const NOTE_INSET = 5;
const THIN: Filter[] = [glow([0, 0, 0, 255], 2, 8)];
/** The largest stretch of a shape that reaches one edge of the band only. */
const MAX_ONE = 1.6;

/** The fixes of one shot, ticks `from`..`to`. `copies`: a copy of the root object at depth `depth`, moved by `dx` (twips
 *  of the object: its matrix scales them) and `dy` (twips of the root), just above it (with `char`: only an object of
 *  that character). `scale`: the object at `path`
 *  grows by `s` about its registration point, or about point `at` (twips of the object). `lyricTop`: up to this tick the lyric line goes to the top of the
 *  picture (text at the bottom of the picture). It is the last tick of a line: a line never moves while it shows. `fill`: a box of one colour over the whole picture at root depth `depth` (a ground under
 *  art whose own ground ends). `part`: shape `char` keeps only the contours that `keep` accepts (box in the twips of
 *  the shape): a figure that left the stage, but stays in the strips at the sides, goes. `edges`: shape `char` with
 *  the points on some lines moved (`moveEdges`). `push`: the objects of `chars` move across by `dx(tick)` twips.
 *  `shift`: the root objects at depths `depths` (from, to) move across by `dx` twips.
 *  `tiles`: the sprite at `path` is a lattice of copies of one sprite (`TILE_ROW`, `TILE_COL`): more copies fill its
 *  rows and columns, so that the lattice covers the picture. */
interface Scale { path: number[]; s: number; at?: [number, number] }
interface Shot {
  from: number;
  to: number;
  edges?: { char: number; x: Move[]; y: Move[]; paths?: ReadonlySet<number> };
  push?: { chars: ReadonlySet<number>; dx: (tick: number) => number };
  shift?: { depths: readonly [number, number]; dx: number };
  part?: { char: number; keep: (box: Rect) => boolean };
  copies?: { depth: number; dx: number; dy: number; char?: number }[];
  scale?: Scale | readonly Scale[];
  lyricTop?: number;
  fill?: { depth: number; color: Rgba };
  tiles?: { path: number[] };
}

/** The small Cirnos behind the dancing ones (sprite 157): 12 copies of one sprite in 3 rows, 2600 twips apart. In a row
 *  the copies are 3400 twips apart, and the rows alternate between two places across. The sprite slides one step
 *  across every 30 ticks and jumps back, so the copies at its ends came in and went out at the stage edges. The mod
 *  fills rows -3..3 and the columns to 5 steps on each side. */
const TILE_ROW = 2600;
const TILE_COL = 3400;
const TILE_ROWS = 3;
const TILE_COLS = 5;
/** The first depth of the added copies (above the 12 of the movie, depths 1 to 210). */
const TILE_DEPTH = 1000;

/** The rows of 9s: each row is a sprite of 8 rings, 2316 twips apart (in the twips of the row). The rows alternate,
 *  72 px apart, and move to the sides. */
const RING_ROW = 8 * 2316;
/** The rows of 9s: a copy of each row one row length to each side, and two more rows above the band, in the order of
 *  the rows; the copies keep the exact step of the rings. */
const RING_COPIES = [9, 25, 41, 57].flatMap((depth) => [-RING_ROW, RING_ROW].map((dx) => ({ depth, dx, dy: 0 })))
  .concat([41, 57].flatMap((depth) => [-RING_ROW, 0, RING_ROW].map((dx) => ({ depth, dx, dy: -2880 }))));
/** The arrows that point at Cirno (2.0..3.4 s and 95.3..96.6 s): path 0 of her shape 16, 9 arrows. The shot zooms out to
 *  0.65, and then the tails of the arrows show in the picture. Each tail goes `k` times as far from the start of the
 *  shaft, along the sides of the arrow. */
const ARROWS = { char: 16, path: 0, k: 4 };
/** The rays behind Cirno with the word ENERGY (2.5..3.2 s and 95.7..96.4 s): a mask of rays (17 and 761, the same
 *  shape) over a white disc (21). The disc ends on a circle through the corners of the stage. The mask and the disc
 *  grow by `k` about the centre of the rays (`at`, twips of the stage), so that the rays reach the corners of the
 *  picture. */
const RAYS = { chars: [17, 21, 761], at: [6500, 5970], k: 1.35 };

/** The logo チルミルチルノ at 24.5..27.1 s (shape 138 at depth 4 of root depth 130). Its arrow starts 250 px left of the
 *  centre of the logo, at the left edge of the stage. A bar in the gradient of the arrow (pad: its light end) goes on
 *  to the left, under the logo, past the edge of the picture. Px of the logo. */
const LOGO_TAIL = { from: 734, to: 814, path: [130, 4], char: 138, x0: -1200, x1: -249, half: 6 };

/** The sunrise (88.2..91.0 s, sprite 727). The mountains (715) and the ground (720) are 605 px wide: the stage and 46 px
 *  on each side. They grow across by `k` about their centre, in all ticks of the shot (the rule for plain shapes grew
 *  them by an amount that changed as the camera panned up, so the mountains jumped). The flare of the sun across
 *  (path 1 of 717, a radial gradient) ends at the stage edges: it grows across by `flareK`, with its gradient. */
const SUNRISE = { chars: [715, 720], k: 1.25, flare: 717, flarePath: 1, flareK: 1.7 };

/** The hills behind Cirno at 91.5..93.3 s (shape 730). The shade on the hill at the right (contour 1 of path 4, dark
 *  green) and the top of the hill under it (contour 0 of path 3) go on past the stage edge in straight lines to the end
 *  of the shape: in the picture the shade is a long wedge. From the stage edge (x 5120) on, the edits (`from` path
 *  data becomes `to`) give the hill a round top that comes down to the end of the shape, and close the shade on that
 *  slope as the shade of the hill at the left is. */
const RIDGE: Redraw = {
  char: 730,
  edits: [
    {
      path: 4,
      from: [2, 5602, -3052, 6056, -3220, 1, 6056, -2721, 2, 5796, -2641, 5339, -2569, 1, 4624, -2461],
      to: [
        2, 5050, -2860, 5180, -2905, 2, 5310, -2950, 5420, -2935, 2, 5600, -2905, 5800, -2820,
        2, 5550, -2600, 5120, -2536, 1, 4624, -2461,
      ],
    },
    {
      path: 3,
      from: [1, 5339, -2569, 2, 5796, -2641, 6056, -2721],
      to: [1, 5120, -2536, 2, 5550, -2600, 5800, -2820, 2, 5950, -2775, 6056, -2760],
    },
  ],
};

/** Daiyousei in the line of four (31.1..33.8 s and 103.1..105.7 s, shape 193). Her forearm at the right ends at x 2641
 *  (562 px on the stage), in a cut that the stage edge hid. The edits take the forearm on along its top edge (shade:
 *  path 25, skin: path 24, line: path 27) to x 3700, where it has left the picture at the bottom. The dark outline
 *  (path 0) goes on at the same distance above the top edge. Path 49 is a short red guide line of the artist next to
 *  her hair, outside the stage: it goes. */
const DAIYOUSEI: Redraw = {
  char: 193,
  edits: [
    {
      path: 24,
      from: [0, 2641, 2762, 1, 2624, 3220],
      to: [0, 3700, 3270, 1, 3700, 3600, 1, 2624, 3600, 1, 2624, 3220],
    },
    { path: 24, from: [2, 2532, 2670, 2641, 2762], to: [2, 2532, 2670, 2641, 2762, 1, 3700, 3270] },
    { path: 25, from: [2, 2525, 2398, 2652, 2450, 1, 2641, 2762], to: [2, 2525, 2398, 2652, 2450, 1, 3700, 2960, 1, 3700, 3270, 1, 2641, 2762] },
    { path: 27, from: [2, 2525, 2398, 2652, 2450, 1, 2641, 2762, 1, 2624, 3220], to: [2, 2525, 2398, 2652, 2450, 1, 3700, 2960, 0, 2624, 3220] },
    {
      path: 0,
      from: [2, 2726, 2362, 2744, 2391, 2, 2763, 2419, 2762, 2454, 1, 2734, 3224, 2, 2732, 3268, 2700, 3299, 2, 2668, 3330, 2624, 3330],
      to: [1, 3760, 2868, 1, 3760, 3700, 1, 2624, 3700, 1, 2624, 3330],
    },
    { path: 49, from: [0, 2436, 823, 1, 2446, 842], to: [] },
  ],
};

/** Mystia drinking in the line of four (43 s, shape 225). The dark outline of the shape (path 0) goes round her wing
 *  at the left only where the stage showed it: the lower feathers have small dark pieces, the rest has none. The
 *  wing fills (paths 1 to 4) get a stroke in the colour of the outline under them, after path 0. The fills cover its
 *  inner half, so the outer half is the outline. `width` is twice the distance of the movie's outline from the fills. */
const MYSTIA = { char: 225, wing: [1, 2, 3, 4], width: 220 };

/** Cirno looks up (92.1 s, shape 745): her lowest wing stops in a flat cut 50 px above the bottom of the picture. Its
 *  light fill (path 0), its shade (path 1) and its lines (path 2) go on in their directions, out of the picture. */
const WING: Redraw = {
  char: 745,
  edits: [
    { path: 0, from: [1, -2184, 1901, 1, -3086, 1901], to: [1, -2953, 3100, 1, -3746, 3100] },
    { path: 1, from: [1, -1773, 1901, 1, -2184, 1901], to: [1, -2262, 3100, 1, -2953, 3100] },
    { path: 2, from: [0, -1773, 1901], to: [0, -2262, 3100] },
    { path: 2, from: [1, -3086, 1901], to: [1, -3746, 3100] },
  ],
};

/** Cirno with her arms up (93 s, shape 750): her arms end just above the top of the band, where the bar hid them, and
 *  have no hands. Each arm gets the raised fist of her shape 16 (2 s): its light fill (path 58), its shade fill (path
 *  59) and its lines (path 60), in the skin styles of shape 750 (`light`, `shade`, `line`). A hand is mirrored when
 *  `flip`, scaled by `s`, turned by `turn` (radians), and the base of the fist (`base`, twips of shape 16) goes to
 *  `at` (twips of shape 750). The fists draw after path `after` (the lines of the arm at the left). */
const FIST = { from: 16, paths: [58, 59, 60], base: [1000, -1600] } as const;
interface Hand { at: [number, number]; turn: number; s: number; flip: boolean }
/** Cirno waves (91.7 and 91.9 s, shapes 740 and 742): the wrist of her raised arm ends in a cut just above the band. */
const WAVE = { light: 2, shade: 5, line: 8, after: 7, hands: [{ at: [1430, -3080], turn: 0.1, s: 0.86, flip: false }] };
const FISTS: readonly { char: number; light: number; shade: number; line: number; after: number; hands: readonly Hand[] }[] = [
  {
    char: 750, light: 24, shade: 26, line: 12, after: 40,
    hands: [
      { at: [-3250, -2850], turn: -0.36, s: 0.9, flip: true },
      { at: [3250, -3150], turn: 0.42, s: 0.9, flip: false },
    ],
  },
  { char: 740, ...WAVE, hands: WAVE.hands as Hand[] },
  { char: 742, ...WAVE, hands: WAVE.hands as Hand[] },
];

/** The five who jump up one after the other (LVUP, 36.3..37.7 s and 108.2..109.6 s): each comes in at the right, and the
 *  row moves left, until its first figure is past the left edge of the stage. The box of the shot has room for all five:
 *  as the first figure (root depth `first`) goes from `x0` to `x1` (twips), the row (root depths `depths`) moves back
 *  by up to `dx`, so it ends in the middle. */
const ROW = { x0: 5080, x1: -1500, dx: 1820 };
const ROWS: readonly { from: number; to: number; first: number; depths: readonly [number, number] }[] = [
  { from: 1087, to: 1132, first: 196, depths: [127, 196] },
  { from: 3245, to: 3293, first: 197, depths: [128, 197] },
];

/** The fence at night (86.4..88.2 s: shape 699, and the box 698 that wipes it in) stops 5 px from the stage edges: both
 *  are `k` times as wide about the middle of the stage. */
const FENCE = { from: 2557, to: 2645, chars: new Set([698, 699]), k: 1.4 };

/** The step (twips) between the copies of the wall of words at 76 s: its width and a space. */
const WALL_STEP = 10400;

/** The turning sunburst behind the Conagusuri logo: a disc that does not reach the corners of the picture. */
const SUNBURST = { path: [3, 1], s: 1.32 };

/** The legs of Sakuya at 47.8 s. */
const SAKUYA: Scale = { path: [147], s: 1.3, at: [-200, 3210] };

const SHOTS: readonly Shot[] = [
  // the logo of Conagusuri on its sunburst; the rows of 9s fade in over it
  { from: 140, to: 196, scale: SUNBURST },
  { from: 197, to: 214, scale: SUNBURST, copies: RING_COPIES },
  { from: 215, to: 493, copies: RING_COPIES },
  // the old picture with the told tale: the box of the tale stays at the right edge of the picture
  { from: 1934, to: 1983, push: { chars: new Set([459, 463]), dx: () => BUST.x + BUST.width - STAGE_W } },
  // Cirno in the spotlight, Marisa and Reimu (58.4 s): with the whole of Reimu (art.ts) the group is wider at the right, so
  // the shot moves left and stays in the middle of the picture
  { from: 1752, to: 1772, shift: { depths: [126, 154], dx: -1410 } },
  // the camera pans left: Patchouli leaves at the right side, but the stage edge only hides her; she goes on out of
  // the picture
  { from: 1662, to: 1664, push: { chars: new Set([373, 375]), dx: (t) => (t - 1661) * 600 } },
  // the frame of the game screen: four dark panels and a light cross; its outer edges go to the edges of the picture
  // (the box in the twips of the shape, which sits at the centre of the stage), the play field and the score stay.
  // The shot is centred (`CENTRED`): the frame moves up, so its bottom edge goes down by more than that
  { from: 1533, to: 1553, edges: { char: 306, x: [[-5120, -7000], [5120, 7000]], y: [[-2880, -4900], [2880, 4100]], paths: new Set([3, 4]) } },
  // the room with the sliding doors: the doors grow up to the top of the picture (the shape sits 192 px down), the
  // floor grows to the sides of the wall, and the room grows a little across
  { from: 2013, to: 2032, edges: { char: 470, x: [[-5118, -6005], [5351, 6229]], y: [[-3006, -4800]] } },
  // the television: the bezel (a box with a round hole) grows to the edges of the picture, the hole stays
  { from: 2033, to: 2053, edges: { char: 478, x: [[-5120, -7500], [5120, 7500]], y: [[-3840, -5500]] } },
  // the sunburst behind the shopping host: a disc that does not reach the corners of the picture
  { from: 2074, to: 2093, scale: { path: [125, 1], s: 1.3 } },
  // the test paper on the desk: the desk is a turned box that does not reach the corners of the picture; a box of the
  // colour of the desk lies under it
  { from: 2475, to: 2510, fill: { depth: 124.5, color: [173, 124, 61, 255] } },
  // the doctor flies out to the right and stays just outside the stage; the frame at the left of her shape stays
  { from: 2133, to: 2158, part: { char: 494, keep: (b) => b.xmax < 1000 } },
  // the page of the game screen with its numbered list at the bottom of the picture: the white page and the green frame
  // of the two boards grow to the sides, and the frame goes on above the boards.
  // At its end the wall of words behind Utsuho wipes in over it, with its copies
  {
    from: 2159, to: 2251, lyricTop: 2236, copies: [-WALL_STEP, WALL_STEP].map((dx) => ({ depth: 135, char: 523, dx, dy: 0 })),
    edges: { char: 501, x: [[-5120, -8000], [5120, 8000]], y: [[-3840, -6000]], paths: new Set([0, 9]) },
  },
  // lines of dialogue at the bottom of the picture, on a dark box that stops 7 px from the stage edges: the box goes
  // to the edges of the picture
  { from: 2557, to: 2645, lyricTop: 2642, edges: { char: 459, x: [[-5000, -7000], [5000, 7000]], y: [] } },
  // the wall of words behind Utsuho (76 s, sprite 523): a block of lines 505 px wide that scrolls up. It is as wide as
  // the stage, so its edges show in the picture: a copy of the block on each side makes the lines go on
  { from: 2252, to: 2325, copies: [{ depth: 128, dx: -WALL_STEP, dy: 0 }, { depth: 128, dx: WALL_STEP, dy: 0 }] },
  { from: 2326, to: 2332, copies: [{ depth: 139, dx: -WALL_STEP, dy: 0 }, { depth: 139, dx: WALL_STEP, dy: 0 }] },
  // the sunrise: the sky is a box with a radial gradient that ends at the top of the band; the box grows (the gradient
  // stays, its last colour fills the new parts)
  { from: 2646, to: 2731, fill: { depth: 124.5, color: [0, 0, 0, 255] }, edges: { char: 714, x: [[-6034, -8000], [6034, 8000]], y: [[-6172, -9000]] } },
  // the white ground of the close up of Cirno and of her words: its left part is the white outline of Cirno, which
  // ends; a white box under it fills the picture
  { from: 2412, to: 2474, fill: { depth: 135.5, color: [255, 255, 255, 255] } },
  // the fairies behind Cirno among the 9s (ground 430) pan left. Grown tick by tick to cover the picture, the ground
  // zoomed and moved down as it panned, with a jump at 1832. It grows once for the whole shot, about a point near its
  // right edge, so that it covers the picture at the first and the last tick, and it pans as in the movie
  { from: 1824, to: 1851, scale: { path: [173], s: 1.18, at: [5200, 0] } },
  // the picture of Marisa, Cirno and Rinnosuke pans down: it grows evenly to cover the picture, about a point under its
  // centre, so that the flat top of Marisa's hat stays above the picture at the end of the pan
  { from: 2936, to: 2972, scale: { path: [125], s: 1.35, at: [0, 1300] } },
  // the rays of light behind Cirno with her arms up (93 s): a mask of rays (morph 752, root depth 132) over a white
  // glow ends at the stage edges; it grows about the centre of the glow, where the rays meet
  { from: 2788, to: 2799, scale: { path: [132], s: 1.35, at: [4881, 5379] } },
  // the legs of Sakuya (sprite 264): her shape stops just above the band, and its top edge has bits of her ribbon.
  // She grows about her feet until her top passes the top of the picture
  // At the first tick the rays are still 406 px right: they grow so far that they reach the left edge of the picture
  { from: 1434, to: 1434, scale: [SAKUYA, { path: [125], s: 1.95 }] },
  { from: 1435, to: 1455, scale: SAKUYA },
  // the small Cirnos behind the dancing ones: the lattice covers the picture
  { from: 815, to: 1337, tiles: { path: [125, 1] } },
  { from: 2973, to: 3497, tiles: { path: [126, 1] } },
];

/** The stretch on one axis of a box `lo..hi` that passes the band edges `b0`/`b1`, so that it covers the shown edges
 *  `to0`/`to1`: [scale, origin]. A box that covers them already does not change. When the box reaches past both band
 *  edges, its part inside the band (`b0 - TOL`..`b1 + TOL`) maps onto the shown box: what the bars hid stays hidden. */
function axis(lo: number, hi: number, b0: number, b1: number, to0: number, to1: number): [number, number] {
  if (lo <= to0 && hi >= to1) return [1, 0];
  const l = lo <= b0, r = hi >= b1;
  if (l && r) {
    if (lo > to0 && hi < to1) {
      const a = Math.max(lo, b0 - TOL), z = Math.min(hi, b1 + TOL);
      const s = (to1 - to0) / (z - a);
      return [s, (to0 - s * a) / (1 - s)];
    }
    // one side is covered: grow the other from it
    return lo > to0 ? [(hi - to0) / (hi - lo), hi] : [(to1 - lo) / (hi - lo), lo];
  }
  if (l && lo > to0) {
    const s = (hi - to0) / (hi - lo);
    return s <= MAX_ONE ? [s, hi] : [1, 0];
  }
  if (r && hi < to1) {
    const s = (to1 - lo) / (hi - lo);
    return s <= MAX_ONE ? [s, lo] : [1, 0];
  }
  return [1, 0];
}

/** The least even growth on one axis of a box `lo..hi` that covers the shown edges `to0`/`to1`: [scale, origin]. A
 *  box that covers one edge grows from that edge, a box that covers none grows about its centre. */
function cover(lo: number, hi: number, to0: number, to1: number): [number, number] {
  const l = lo <= to0, r = hi >= to1;
  if (l && r) return [1, lo];
  if (l) return [(to1 - lo) / (hi - lo), lo];
  if (r) return [(hi - to0) / (hi - lo), hi];
  const c = (lo + hi) / 2;
  return [Math.max((c - to0) / (c - lo), (to1 - c) / (hi - c)), c];
}

/** Shape `s` with longer arrows in path `index`: on each contour, the two points farthest from the origin of the shape
 *  (the tail) go `k` times as far from the point next to them on the contour (the start of the shaft). */
function longArrows(s: Shape, index: number, k: number): Shape {
  const to = new Map<string, readonly [number, number]>();
  for (const c of subpaths(s.paths[index]!.path)) {
    const pts: [number, number][] = [];
    mapPath(c, (x, y) => { pts.push([x, y]); return [x, y]; });
    // a closed contour ends on its first point
    const [x0, y0] = pts[0]!, [xn, yn] = pts[pts.length - 1]!;
    if (pts.length > 1 && x0 === xn && y0 === yn) pts.pop();
    const n = pts.length;
    const far = pts.map((_p, i) => i).sort((a, b) => Math.hypot(...pts[b]!) - Math.hypot(...pts[a]!)).slice(0, 2);
    for (const i of far) {
      const j = far.includes((i + 1) % n) ? (i - 1 + n) % n : (i + 1) % n;
      const [px, py] = pts[i]!, [qx, qy] = pts[j]!;
      to.set(`${px},${py}`, [qx + (px - qx) * k, qy + (py - qy) * k]);
    }
  }
  return mapShape(s, (x, y) => to.get(`${x},${y}`) ?? [x, y], (p) => p === index);
}

/** The shout of Cirno (2414..2474): "Whoever says idiot is the idiot, you idiot!!" in big letters (root depths `depths`)
 *  beside her torn face. The movie sets them in the white space up to the stage edge; the picture has more white space,
 *  so the words are `k` times larger about their centre `from`, which goes to `to` (twips), its middle. */
const SHOUT = { from: 2412, to: 2474, depths: [154, 172], k: 1.16, at: [8020, 3840], mid: [8300, 3560] } as const;

/** The white panel with the torn left edge over the face of Cirno (2412..2474): its outline (562) and the panel (563).
 *  The other edges go far out of the picture. The two corners at the left go out along the last tooth, so that the
 *  outline keeps its width. Twips of the shapes. */
const TORN = {
  chars: [562, 563],
  move: (x: number, y: number): [number, number] => {
    const up = y <= -2700, down = y >= 3140;
    return [x > 7000 ? x + 5000 : up ? x - 1060 : down ? x - 1170 : x, up ? y - 2000 : down ? y + 2000 : y];
  },
};

/** A move of the points on one line of a shape (`[from, to]`, twips of the shape). */
type Move = [number, number];

/** Shape `s` with the points of its paths `only` (indices in `s.paths`; default all) whose x (or y) is the `from` of a
 *  move moved to its `to`: the outer edges of a frame or a wall grow, what is inside stays. */
function moveEdges(s: Shape, xs: readonly Move[], ys: readonly Move[], only?: ReadonlySet<number>): Shape {
  const mx = new Map(xs), my = new Map(ys);
  return mapShape(s, (x, y) => [mx.get(x) ?? x, my.get(y) ?? y], only && ((k) => only.has(k)));
}

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'chirumiru',
  stage: PICTURE,
  clip: CLIP,
  view: boxAt,
  load: (define, doc) => {
    const local = (c: Instance): Rect | null => {
      const ch = doc.characters[c.char];
      if (ch?.kind === 'shape') return ch.bounds;
      if (ch?.kind === 'morph') {
        // the box at the ratio of the object: a wipe (a morph of a box) grows as the box it is now
        const a = ch.startBounds, b = ch.endBounds, r = c.ratio / 65535;
        return { xmin: a.xmin + (b.xmin - a.xmin) * r, xmax: a.xmax + (b.xmax - a.xmax) * r, ymin: a.ymin + (b.ymin - a.ymin) * r, ymax: a.ymax + (b.ymax - a.ymax) * r };
      }
      return null;
    };
    const grown: { path: number[]; matrix: Matrix }[] = [];
    /** The shapes that the mod made wide enough itself: the rules below never grow them. */
    const kept = new Set<number>();
    /** The masks outside the band: the original shows nothing of what they clip, so they go away. */
    const shut: number[][] = [];
    /** Finds the shapes below `n` (`world`: its matrix in root twips) that pass the edges of the band, for the shown
     *  box `to`. */
    const find = (n: Instance, world: Matrix, path: number[], to: Box) => {
      // a sprite that a mod composed in place of a shape (the shape, patches over it, words) grows as one
      const ch = doc.characters[n.char];
      const composed = path.length > 0 && ch?.kind === 'sprite' && ch.timeline.frames.length === 1 && !ch.timeline.frames[0]!.ops.length;
      for (const c of n.children.values()) {
        const w = mul(world, c.matrix);
        const p = [...path, c.depth];
        /** Grows the object at `p` (world matrix `w`) by `s` (root twips). */
        const grow = (s: Matrix) => {
          if (!composed) grown.push({ path: p, matrix: mul(invert(world)!, mul(s, w)) });
          else if (grown[grown.length - 1]?.path !== path) grown.push({ path, matrix: mul(n.matrix, mul(invert(world)!, mul(s, world))) });
        };
        const lb = local(c);
        if (!lb) {
          if (c.children.size) find(c, w, p, to);
          continue;
        }
        const b = box(w, lb);
        if (c.clip !== undefined && (b.ymax <= BAND.ymin || b.ymin >= BAND.ymax || b.xmax <= BAND.xmin || b.xmin >= BAND.xmax)) {
          shut.push(p);
          continue;
        }
        const id = alias.get(c.char) ?? c.char;
        const across = b.xmin <= BAND.xmin && b.xmax >= BAND.xmax, down = b.ymin <= BAND.ymin && b.ymax >= BAND.ymax;
        // a shape grows a little past the edges of the picture: an outline on its edge does not show
        // (the bottom of the picture is the bottom of the band: nothing there was hidden)
        const x0 = to.x - OVER, x1 = to.x + to.width + OVER, y0 = to.y - OVER, y1 = to.y + to.height;
        if (BURSTS.has(id)) {
          const ax = (b.xmin + b.xmax) / 2, ay = (b.ymin + b.ymax) / 2;
          // stripes may stop up to 2 TOL from an edge of the band (the red and white stripes stop 7 px from it)
          const kx = Math.max(1, b.xmin <= BAND.xmin + TOL ? (ax - x0) / (ax - b.xmin) : 1, b.xmax >= BAND.xmax - TOL ? (x1 - ax) / (b.xmax - ax) : 1);
          const ky = Math.max(1, b.ymin <= BAND.ymin ? (ay - y0) / (ay - b.ymin) : 1, b.ymax >= BAND.ymax ? (y1 - ay) / (b.ymax - ay) : 1);
          if (kx === 1 && ky === 1) continue;
          grow({ a: kx, b: 0, c: 0, d: ky, tx: ax - kx * ax, ty: ay - ky * ay });
          continue;
        }
        if (WALLS.has(id)) {
          const l = b.xmin > x0, r = b.xmax < x1;
          if (!across || (!l && !r)) continue;
          // a wall grows about its far edge when one side is short, about its centre when both are
          const ax = l && r ? (b.xmin + b.xmax) / 2 : l ? b.xmax : b.xmin, ay = (b.ymin + b.ymax) / 2;
          const k = Math.max(l ? (ax - x0) / (ax - b.xmin) : 1, r ? (x1 - ax) / (b.xmax - ax) : 1);
          grow({ a: k, b: 0, c: 0, d: k, tx: ax - k * ax, ty: ay - k * ay });
          continue;
        }
        // a disc of a radial gradient that fades out (a glow, a ring) never grows; one with an opaque edge grows evenly
        const radial = round(c.char);
        if (radial === 'fades' || KEEP.has(id) || kept.has(c.char)) continue;
        // a bitmap is a picture: it grows evenly too
        const ground = GROUNDS.has(id) || ((radial === 'opaque' || bitmap(c.char)) && contours(c.char) <= PLAIN);
        if (ground) {
          if (!across || !down) continue;
          const [kx, ax] = cover(b.xmin, b.xmax, x0, x1), [ky, ay] = cover(b.ymin, b.ymax, y0, y1);
          const k = Math.max(kx, ky);
          if (k === 1) continue;
          grow({ a: k, b: 0, c: 0, d: k, tx: ax - k * ax, ty: ay - k * ay });
          continue;
        }
        if (!STRETCH.has(id) && contours(c.char) > PLAIN) continue;
        // a shape that reaches one edge of an axis grows on that axis only when it spans the band on the other axis
        // (a strip along an edge); a ring or a bubble that passes an edge keeps its form
        const [sx, ox] = across || down ? axis(b.xmin, b.xmax, BAND.xmin, BAND.xmax, x0, x1) : [1, 0];
        const [sy, oy] = across || down ? axis(b.ymin, b.ymax, BAND.ymin, BAND.ymax, y0, y1) : [1, 0];
        if (sx === 1 && sy === 1) continue;
        grow({ a: sx, b: 0, c: 0, d: sy, tx: ox - sx * ox, ty: oy - sy * oy });
      }
    };
    const count = new Map<number, number>();
    /** The number of contours of character `id` (0 for a sprite or a text). */
    const contours = (id: number): number => {
      let n = count.get(id);
      if (n === undefined) {
        const ch = doc.characters[id];
        n = ch?.kind === 'shape' || ch?.kind === 'morph' ? ch.paths.reduce((s, p) => s + subpaths(p.path).length, 0) : 0;
        count.set(id, n);
      }
      return n;
    };
    const rounds = new Map<number, 'fades' | 'opaque' | null>();
    /** Whether all fills of character `id` are radial, and whether the last stop of one of them is clear. */
    const round = (id: number): 'fades' | 'opaque' | null => {
      let r = rounds.get(id);
      if (r === undefined) {
        const ch = doc.characters[id];
        const fills = ch?.kind === 'shape' ? ch.fills : ch?.kind === 'morph' ? ch.fills.flatMap((f) => [f.start, f.end]) : [];
        const radials = fills.flatMap((f) => (f.type === 'radial' || f.type === 'focal' ? [f] : []));
        r = !radials.length || radials.length < fills.length ? null : radials.some((f) => f.stops[f.stops.length - 1]!.color[3] === 0) ? 'fades' : 'opaque';
        rounds.set(id, r);
      }
      return r;
    };
    const bitmaps = new Map<number, boolean>();
    /** Whether shape `id` has a bitmap fill. */
    const bitmap = (id: number): boolean => {
      let r = bitmaps.get(id);
      if (r === undefined) {
        const ch = doc.characters[id];
        r = ch?.kind === 'shape' && ch.fills.some((f) => f.type === 'bitmap');
        bitmaps.set(id, r);
      }
      return r;
    };
    const parts = new Map<Shot, Map<number, number>>();
    /** The shape of the movie for each shape of a shot fix (the sets above name the shapes of the movie). */
    const alias = new Map<number, number>();
    for (const s of SHOTS) {
      if (s.part) {
        const { char, keep } = s.part;
        parts.set(s, new Map([[char, define(subset(shapeOf(doc, char, 'chirumiru wide'), (_k, b) => keep(b))).id]]));
      }
      if (s.edges) {
        const { char, x, y, paths } = s.edges;
        const id = define(moveEdges(shapeOf(doc, char, 'chirumiru wide'), x, y, paths)).id;
        parts.set(s, new Map([[char, id]]));
        alias.set(id, char);
      }
    }
    // the boxes of the shots with `fill`: a little larger than the clip box of the picture, so their edges do not show
    const whole: Rect = { xmin: CLIP.x - OVER, xmax: CLIP.x + CLIP.width + OVER, ymin: CLIP.y - OVER, ymax: CLIP.y + CLIP.height + OVER };
    const fills = new Map(SHOTS.flatMap((s) => (s.fill ? [[s, object({ char: define(solid([rect(whole)], s.fill.color)).id, depth: s.fill.depth })]] : [])));
    /** The shapes that the mod draws longer or larger in all ticks. */
    const swaps = new Map([[ARROWS.char, define(longArrows(shapeOf(doc, ARROWS.char, 'chirumiru wide'), ARROWS.path, ARROWS.k)).id]]);
    const riseClouds = define(moveEdges(shapeOf(doc, RISE.char, 'chirumiru wide'), [], [RISE.clouds], new Set([2]))).id;
    const t = LOGO_TAIL;
    const logo = shapeOf(doc, t.char, 'chirumiru wide');
    const tailBox = { xmin: t.x0 * 20, xmax: t.x1 * 20, ymin: -t.half * 20, ymax: t.half * 20 };
    const tail = define({ ...logo, bounds: tailBox, fills: [logo.fills[0]!], lines: [], paths: [{ kind: 'fill', style: 0, path: rect(tailBox) }] }).id;
    for (const char of SUNRISE.chars) {
      const id = define(widen(shapeOf(doc, char, 'chirumiru wide'), 0, SUNRISE.k)).id;
      swaps.set(char, id);
      kept.add(id);
    }
    /** Puts shape `s` in place of the shape `char` of the movie in all ticks. `fixed`: the rules never grow it. */
    const put = (char: number, s: Shape, fixed = true) => {
      const id = define(s).id;
      swaps.set(char, id);
      if (fixed) kept.add(id);
    };
    for (const char of STRIPES.chars) put(char, moreStripes(shapeOf(doc, char, 'chirumiru wide'), STRIPES.period, STRIPES.k));
    for (const { char, k, at, top, keep } of SCENERY) put(char, zoomed(shapeOf(doc, char, 'chirumiru wide'), k, at, top, keep));
    {
      const { morph, shape, to } = GLOW;
      const out = (p: PathData) => mapPath(p, (x, y) => [x === 0 ? to.xmin : x === 10240 ? to.xmax : x, y === BAND_TOP ? to.ymin : y === BAND_TOP + BAND_HEIGHT ? to.ymax : y]);
      const m = doc.characters[morph], s = shapeOf(doc, shape, 'chirumiru wide');
      if (m?.kind !== 'morph') throw new Error(`chirumiru wide: character ${morph} is not a morph`);
      put(shape, { ...s, bounds: { ...s.bounds, ...to }, paths: s.paths.map((p) => ({ ...p, path: out(p.path) })) });
      const id = define({
        ...m, startBounds: { ...m.startBounds, ...to }, endBounds: { ...m.endBounds, ...to },
        paths: m.paths.map((p) => ({ ...p, path: out(p.path), end: out(p.end) })),
      }).id;
      swaps.set(morph, id);
      kept.add(id);
    }
    put(WING.char, redraw(shapeOf(doc, WING.char, 'chirumiru wide'), WING));
    put(416, wholeReimu(doc));
    {
      const { cirno, outline } = ribbon(doc);
      put(550, cirno);
      put(549, outline);
    }
    {
      const s = shapeOf(doc, SUNRISE.flare, 'chirumiru wide'), k = SUNRISE.flareK;
      const p = s.paths[SUNRISE.flarePath]!;
      if (p.kind !== 'fill') throw new Error('chirumiru wide: the flare of the sun is not a fill');
      const fills = s.fills.map((f, i) => (i !== p.style || f.type === 'solid' || f.type === 'bitmap' ? f
        : { ...f, matrix: { ...f.matrix, a: f.matrix.a * k, c: f.matrix.c * k, tx: f.matrix.tx * k } }));
      swaps.set(SUNRISE.flare, define({ ...mapShape(s, (x, y) => [x * k, y], (n) => n === SUNRISE.flarePath), fills }).id);
    }
    {
      const id = define(redraw(shapeOf(doc, RIDGE.char, 'chirumiru wide'), RIDGE)).id;
      swaps.set(RIDGE.char, id);
      // it stays one of the grounds
      alias.set(id, RIDGE.char);
    }
    swaps.set(DAIYOUSEI.char, define(redraw(shapeOf(doc, DAIYOUSEI.char, 'chirumiru wide'), DAIYOUSEI)).id);
    {
      const s = shapeOf(doc, MYSTIA.char, 'chirumiru wide');
      const ink = s.fills[0]!;
      if (s.paths[0]!.kind !== 'fill' || ink.type !== 'solid') throw new Error('chirumiru wide: the outline of Mystia is not a solid fill');
      const style = s.lines.length;
      const pen: LineStyle = {
        width: MYSTIA.width, color: ink.color, startCap: 'round', endCap: 'round', join: 'round', miter: 3,
        noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
      };
      const rims = MYSTIA.wing.map((k): DrawPath => ({ kind: 'line', style, path: s.paths[k]!.path }));
      const pad = MYSTIA.width / 2, b = s.bounds;
      swaps.set(MYSTIA.char, define({
        ...s, lines: [...s.lines, pen], paths: [s.paths[0]!, ...rims, ...s.paths.slice(1)],
        bounds: { xmin: b.xmin - pad, xmax: b.xmax + pad, ymin: b.ymin - pad, ymax: b.ymax + pad },
      }).id);
    }
    for (const fist of FISTS) {
      const s = shapeOf(doc, fist.char, 'chirumiru wide'), from = shapeOf(doc, FIST.from, 'chirumiru wide');
      const [bx, by] = FIST.base;
      const hands = fist.hands.flatMap((h) => {
        const c = Math.cos(h.turn) * h.s, n = Math.sin(h.turn) * h.s, [ax, ay] = h.at, m = h.flip ? -1 : 1;
        const move = (x: number, y: number): [number, number] => {
          const dx = (x - bx) * m, dy = y - by;
          return [Math.round(ax + c * dx - n * dy), Math.round(ay + n * dx + c * dy)];
        };
        return FIST.paths.map((i, k): DrawPath => {
          const p = from.paths[i]!;
          return { ...p, style: [fist.light, fist.shade, fist.line][k]!, path: mapPath(p.path, move) };
        });
      });
      const bounds = hands.reduce((b, p) => {
        const r = pathBox(p.path);
        return { xmin: Math.min(b.xmin, r.xmin), xmax: Math.max(b.xmax, r.xmax), ymin: Math.min(b.ymin, r.ymin), ymax: Math.max(b.ymax, r.ymax) };
      }, s.bounds);
      const paths = [...s.paths.slice(0, fist.after + 1), ...hands, ...s.paths.slice(fist.after + 1)];
      swaps.set(fist.char, define({ ...s, bounds, paths }).id);
    }
    for (const char of TORN.chars) swaps.set(char, define(mapShape(shapeOf(doc, char, 'chirumiru wide'), TORN.move)).id);
    const [rx, ry] = RAYS.at;
    for (const char of RAYS.chars) {
      const s = mapShape(shapeOf(doc, char, 'chirumiru wide'), (x, y) => [rx + (x - rx) * RAYS.k, ry + (y - ry) * RAYS.k]);
      swaps.set(char, define(s).id);
    }
    // the Japanese lyric line gets the edge of the English one
    for (const [id, to] of relook(define, doc, LYRICS, SUB, 0.3)) swaps.set(id, to);
    // the English lyric lines (the `english` mod is before this one) on one line
    for (const ch of Object.values(doc.characters)) {
      const one = ch.kind === 'shape' ? oneLine(ch, SUB_WIDTH) : undefined;
      if (one) swaps.set(ch.id, define(one).id);
    }
    const depths: number[] = [];
    return (tick, f) => {
      for (const l of LOWERED) {
        if (tick < l.from || tick > l.to) continue;
        for (const c of f.root.children.values()) if (l.chars.has(c.char) || (l.depths && c.depth >= l.depths[0] && c.depth <= l.depths[1])) depths.push(c.depth);
        for (const d of depths) f.edit({ path: [d] }, (c) => { c.matrix = { ...c.matrix, tx: c.matrix.tx + (l.dx ?? 0) * 20, ty: c.matrix.ty + l.dy * 20 }; });
        depths.length = 0;
      }
      for (const { from, to, depths: ds, axis: way, at0, at1, by } of ENTRIES) {
        const first = tick >= from && tick <= to ? f.at([ds[0]!]) : undefined;
        if (!first) continue;
        const d = (by * (at1 * 20 - first.matrix[way])) / (at1 - at0);
        for (const depth of ds) f.edit({ path: [depth] }, (c) => { c.matrix = { ...c.matrix, [way]: c.matrix[way] + d }; });
      }
      f.swap(swaps);
      const shown = boxAt(tick);
      /** How far the objects of a centred shot move up. */
      const centre = BAND_TOP + BAND_HEIGHT / 2 - (shown.y + shown.height / 2);
      const shot = SHOTS.find((s) => tick >= s.from && tick <= s.to);
      // the bars go (the black box 3 is also a black screen: it goes only as a bar)
      for (const c of f.root.children.values()) {
        const ch = doc.characters[c.char];
        if (!BARS.has(c.char) || ch?.kind !== 'shape') continue;
        const b = box(c.matrix, ch.bounds);
        if (c.char !== 3 || b.ymax - b.ymin < 1100) depths.push(c.depth);
      }
      for (const d of depths) f.remove({ path: [d] });
      depths.length = 0;
      const part = shot && parts.get(shot);
      if (part) f.swap(part);
      // the note under the picture goes to the lower left corner, with a thin outline, while the original shows it
      const note = f.at([NOTE]);
      const noteText = note && doc.characters[note.char];
      if (noteText?.kind === 'text') {
        if (tick < NOTE_TICKS[0]! || tick > NOTE_TICKS[1]!) f.remove({ path: [NOTE] });
        else {
          const b = noteText.bounds;
          f.edit({ path: [NOTE] }, (c) => {
            c.matrix = { ...c.matrix, tx: shown.x + NOTE_INSET * 20 - b.xmin, ty: shown.y + shown.height - NOTE_INSET * 20 - b.ymax };
            c.filters = THIN;
          });
        }
      }
      // the texts of the lower bar move up into the picture
      for (const c of f.root.children.values()) {
        const ch = doc.characters[c.char];
        // (the English lines and the restyled Japanese ones are shapes)
        const words = ch?.kind === 'text' || (ch?.kind === 'shape' && c.depth === lyricDepth(tick));
        if (c.depth !== NOTE && words && c.visible && box(c.matrix, ch.bounds).ymin > BAR_TOP) depths.push(c.depth);
      }
      // (they have the same size and place on the screen in every box)
      const lift = shot?.lyricTop && tick <= shot.lyricTop ? LIFT_TOP : LIFT, k = shown.width / PICTURE.width;
      for (const d of depths) {
        // two lines reach further down than one: they move up more, clear of the edge of the picture
        const c = f.at([d])!, low = box(c.matrix, (doc.characters[c.char] as Shape).bounds).ymax - PICTURE.y - PICTURE.height + SUB_MARGIN;
        const up = Math.max(lift, low);
        const place: Matrix = { a: k, b: 0, c: 0, d: k, tx: shown.x - PICTURE.x * k, ty: shown.y - (PICTURE.y + up) * k };
        f.edit({ path: [d] }, (c) => {
          c.matrix = mul(place, c.matrix);
          if (doc.characters[c.char]?.kind === 'text') c.filters = outline(k);
        });
      }
      depths.length = 0;
      shot?.copies?.forEach(({ depth, dx, dy, char }, i) => {
        const c = f.at([depth]);
        if (!c || (char !== undefined && c.char !== char)) return;
        const m = c.matrix;
        f.add({ ...c, depth: depth + 0.01 * (i + 1), matrix: { ...m, tx: m.tx + m.a * dx, ty: m.ty + m.b * dx + dy }, key: `${c.key}:copy${i}` });
      });
      if (shot?.tiles) {
        const { path } = shot.tiles, kids = [...(f.at(path)?.children.values() ?? [])];
        const first = kids[0];
        if (first) {
          // the place across of each row parity, and the places that the movie fills
          const y0 = first.matrix.ty, phase = [0, 0], have = new Set<string>();
          for (const c of kids) {
            const r = Math.round((c.matrix.ty - y0) / TILE_ROW);
            phase[r & 1] = ((c.matrix.tx % TILE_COL) + TILE_COL) % TILE_COL;
            have.add(`${c.matrix.tx},${c.matrix.ty}`);
          }
          let depth = TILE_DEPTH;
          for (let r = -TILE_ROWS; r <= TILE_ROWS; r++) {
            const ty = y0 + r * TILE_ROW;
            for (let k = -TILE_COLS; k <= TILE_COLS; k++) {
              const tx = phase[r & 1]! + k * TILE_COL;
              if (have.has(`${tx},${ty}`)) continue;
              f.add({ ...first, depth, matrix: { ...first.matrix, tx, ty }, key: `${first.key}:tile${depth}` }, path);
              depth++;
            }
          }
        }
      }
      for (const [char, k] of SWEEPS) f.edit({ char }, (c) => { c.matrix = { ...c.matrix, a: c.matrix.a * k, b: c.matrix.b * k }; });
      f.edit({ under: [], char: BANNERS }, (c) => {
        c.matrix = { ...c.matrix, tx: c.matrix.tx + (shown.x + shown.width - 10240), ty: shown.y + (c.matrix.ty - BAND_TOP) * shown.height / BAND_HEIGHT };
      });
      if (shot?.shift) {
        const { depths: [lo, hi], dx } = shot.shift;
        for (const c of [...f.root.children.values()]) {
          if (c.depth >= lo && c.depth <= hi) f.edit({ path: [c.depth] }, (o) => { o.matrix = { ...o.matrix, tx: o.matrix.tx + dx }; });
        }
      }
      const row = ROWS.find((o) => tick >= o.from && tick <= o.to), first = row && f.at([row.first]);
      if (row && first) {
        const dx = ROW.dx * Math.min(1, Math.max(0, (first.matrix.tx - ROW.x0) / (ROW.x1 - ROW.x0)));
        for (const c of f.root.children.values()) if (c.depth >= row.depths[0] && c.depth <= row.depths[1]) depths.push(c.depth);
        for (const d of depths) f.edit({ path: [d] }, (c) => { c.matrix = { ...c.matrix, tx: c.matrix.tx + dx }; });
        depths.length = 0;
      }
      if (tick >= FENCE.from && tick <= FENCE.to) {
        const { chars, k } = FENCE, mid = STAGE_W / 2;
        f.edit({ under: [], char: chars }, (c) => { c.matrix = mul({ a: k, b: 0, c: 0, d: 1, tx: mid * (1 - k), ty: 0 }, c.matrix); });
      }
      if (shot?.push) {
        const dx = shot.push.dx(tick);
        f.edit({ char: shot.push.chars }, (c) => { c.matrix = { ...c.matrix, tx: c.matrix.tx + dx }; });
      }
      for (const { path, s, at: [px, py] = [0, 0] } of shot?.scale ? [shot.scale].flat() as Scale[] : []) {
        f.edit({ path }, (c) => {
          const m = c.matrix, k = 1 - s;
          c.matrix = { a: m.a * s, b: m.b * s, c: m.c * s, d: m.d * s, tx: m.tx + (m.a * px + m.c * py) * k, ty: m.ty + (m.b * px + m.d * py) * k };
        });
      }
      // the night of the fan shot: its matrix before the grounds grow
      const riseParent = tick >= RISE.from && tick <= RISE.to ? f.at([RISE.path[0]!]) : undefined;
      const riseNight = f.at(RISE.path), riseShape = doc.characters[RISE.char];
      const rise = riseParent && riseNight?.char === RISE.char && riseShape?.kind === 'shape'
        ? { parent: riseParent.matrix, matrix: riseNight.matrix, night: riseShape } : undefined;
      grown.length = 0;
      shut.length = 0;
      find(f.root, IDENTITY, [], shown);
      for (const path of shut) f.edit({ path }, (c) => { c.matrix = { ...c.matrix, ty: c.matrix.ty + FAR }; });
      for (const g of grown) f.edit({ path: g.path }, (c) => { c.matrix = g.matrix; });
      if (tick >= SHOUT.from && tick <= SHOUT.to) {
        const { depths: [lo, hi], k, at: [ax, ay], mid: [mx, my] } = SHOUT;
        const place: Matrix = { a: k, b: 0, c: 0, d: k, tx: mx - k * ax, ty: my - k * ay };
        for (const c of f.root.children.values()) if (c.depth >= lo && c.depth <= hi) depths.push(c.depth);
        for (const d of depths) f.edit({ path: [d] }, (c) => { c.matrix = mul(place, c.matrix); });
        depths.length = 0;
      }
      const centred = CENTRED.find((c) => tick >= c.from && tick <= c.to);
      if (centred) {
        const [lo, hi] = centred.depths;
        for (const c of f.root.children.values()) if (c.depth >= lo && c.depth <= hi && !BOXES.has(c.char)) depths.push(c.depth);
        // an object under a 3D tween draws through its homography: it moves up too
        const up = { ...IDENTITY, ty: -centre };
        for (const d of depths) {
          f.edit({ path: [d] }, (c) => {
            c.matrix = { ...c.matrix, ty: c.matrix.ty - centre };
            if (c.persp) c.persp = homMul(up, c.persp);
          });
        }
        depths.length = 0;
      }
      for (const w of WORDS) {
        if (tick >= w.from && tick <= w.to) f.edit({ path: w.path }, (c) => { c.matrix = { ...c.matrix, ty: c.matrix.ty - centre }; });
      }
      if (rise) {
        const { parent, matrix: m, night } = rise, r = night.bounds, b = box(mul(parent, m), r);
        const mid = (b.xmin + b.xmax) / 2, half = (b.xmax - b.xmin) / 2;
        const t = Math.min(1, Math.max(0, (RISE.top0 - b.ymin) / (RISE.top0 - RISE.end)));
        const top = b.ymin + (RISE.top1 - b.ymin) * t;
        // its bottom goes under the picture too
        const low = Math.max(b.ymax, shown.y + shown.height + OVER);
        const s = Math.max(1, (mid - PICTURE.x) / half, (PICTURE.x + PICTURE.width - mid) / half, (low - top) / (b.ymax - b.ymin));
        const k = 1 - s, px = (r.xmin + r.xmax) / 2, py = r.ymax;
        f.edit({ path: RISE.path }, (c) => {
          c.char = riseClouds;
          c.matrix = { a: m.a * s, b: m.b * s, c: m.c * s, d: m.d * s, tx: m.tx + (m.a * px + m.c * py) * k, ty: m.ty + (m.b * px + m.d * py) * k + (low - b.ymax) / parent.d };
        });
      }
      const logoAt = tick >= t.from && tick <= t.to ? f.at(t.path) : undefined;
      if (logoAt) f.add({ ...logoAt, char: tail, depth: t.path[1]! - 0.5, children: new Map(), key: `${logoAt.key}:tail` }, t.path.slice(0, 1));
      const fill = shot && fills.get(shot);
      if (fill) f.add(fill);
    };
  },
});
