// Chirumiru in English. Every Japanese static text of the movie (the lyric line, the speech bubbles, the credits, the
// game screens) gets an English text in its place: the mod swaps the character, so the English text has the place,
// motion, colour transform, filters and frames of the Japanese one. The English text keeps the baselines and colours
// of the Japanese lines when it has as many lines; else it wraps and shrinks to fit the box of the Japanese text.
// Some lines show glyph by glyph: each glyph is an object of its own. For those (`REVEALS`) the mod removes the glyph
// objects and shows the English line, as many letters of it as the share of the Japanese glyphs that are on screen.
// The translations are by the author of this mod.
import type { Font, Rgba, Shape, StaticText } from '../../src/format/doc';
import { defineMod, object, text, textWidth } from '../../src/mod';
import type { Instance } from '../../src/play';
import { CUTE } from '../fonts/cute';
import { HEAVY } from '../fonts/heavy';
import { MARKER } from '../fonts/marker';
import { MINCHO } from '../fonts/mincho';
import { POP } from '../fonts/pop';
import { ROUND } from '../fonts/round';
import { joinShapes, lettering, letterShapes, restyle, type LetterStyle, type Restyle } from '../letter';
import { subtitle } from '../sub';
import { SUB } from './sub';
import { children, composer, glow, growBox, inPlace, kid, layout, linesOf, merge, metrics, rect, reveal, revealSteps, row, shapeOf, subset, textOf, type Align } from '../kit';

/** How an English text takes the place of a Japanese one. All sizes in stage px. */
interface Fit {
  /** The English text. `\n` breaks a line. */
  en: string;
  /** The box of the Japanese text grows to at least this width and height, around its centre. A text that aligns
   *  left or right keeps that edge of the box and grows across to the other side. */
  w?: number;
  h?: number;
  /** The largest em. Default: the em of the Japanese text. */
  size?: number;
  /** Default: center. */
  align?: Align;
  /** Default: the colours of the Japanese lines. */
  colors?: Rgba[];
  /** The letters: a font like that of the Japanese text, with its weight and edges. Default: `GOTHIC`. */
  type?: Type;
}

/** A font with the weight and the edges of its letters. */
interface Type extends Restyle { font: Font }

/** The Japanese fonts of the movie and the letters that take their place: the soft gothic of the notes and the end card,
 *  the heavy gothic of the signs, the brush of the old scroll and of the game over screen, the heavy mincho of the
 *  shouts, the marker hand of the credits and the speech bubbles. */
const GOTHIC: Type = { font: ROUND, bold: 0.25 };
const SIGN: Type = { font: POP };
const SERIF: Type = { font: MINCHO };
const SHOUT: Type = { font: MINCHO, bold: 0.7 };
const BRUSH: Type = { font: MARKER };
const PEN: Type = { font: CUTE, bold: 0.8 };
/** The heads over the names of the credits: smaller, so thinner. */
const PEN_SMALL: Type = { font: CUTE, bold: 0.45 };

/** A line that shows glyph by glyph. `under`: the depths of the sprite that holds the glyph objects ([] = the root);
 *  `members`: the characters of the glyph objects; `drop`: other characters there that go too (marks over glyphs);
 *  `total`: the glyph objects of the whole line; `depth`: the depth of the English text in the sprite; `area`: its box
 *  in the twips of the sprite. */
interface Reveal {
  from: number;
  to: number;
  under: number[];
  members: number[];
  drop?: number[];
  total: number;
  depth: number;
  area: [number, number, number, number];
  en: string;
  size: number;
  colors: Rgba[];
  align?: Align;
  type: Type;
  /** Big lettering in place of a text: the size of each line as a part of `size`, and the em of a line step (px). */
  big?: { lineScale: number[]; lead: number };
  /** The glyphs shake: the glyph object at `depth` has this ty (twips) at rest, and the English text moves as it does. */
  rest?: number;
}

/** Text `t` with the weight and the edges of `type`: a shape, or the text itself when it has neither. */
const typed = (t: StaticText, type: Type): StaticText | Shape => (type.bold || type.edges ? restyle(t, () => type.font, type) : t);

/** The English text for the Japanese text `jp`. `fonts`: the font of the document for a font of a type. */
function english(jp: StaticText, fit: Fit, fonts: (f: Font) => Font): StaticText | Shape {
  const type = fit.type ?? GOTHIC;
  return typed(inPlace(fit.en, fonts(type.font), growBox(jp.bounds, fit.w, fit.h, fit.align), linesOf(jp), jp.matrix, fit), type);
}

/** The lyric line, by the character of the Japanese line (see sub.ts). `*` marks the words in the accent colour. */
const LYRIC: Record<number, string> = {
  15: '*Chi, chi, Chilmil*, I drink it, full of pep!',
  25: '*Chi, chi, Chilmil*, powdered milk',
  192: '*Chilmil, Chilmil*, full of pep, *Chilmil*',
  202: '*Chilmil*! Drink it and your\nhead gets, *Chilmil*, smarter!',
  224: '*Chilmil, Chilmil*, today too, *Chilmil*',
  233: '*Chilmil*! Drink it and your head is\nin full bloom! It blooms! It falls!',
  284: "I'll be reborn~!",
  324: 'To size up the battle around you\nfast in a danmaku duel!',
  374: "*Lactoferrin*: the protein\nthat makes Cirno's brain grow!",
  396: 'Fire *Frost Columns* at once,\nto answer at once!',
  420: "*Iron, minerals, vitamin C*:\na fighting fairy's good manners!",
  445: "Melt ice into water,\nmix in the powder, and it's ready to drink!",
  464: 'Called an idiot for hundreds of years!\nThose days are nearly over!',
  477: '*Gensokyo TV Shopping!*\nOrder now and get one more can!!',
  498: 'Support for growing brain nerves:\n*DHC sphingomyelin!*',
  505: "I'm not an idiot, you know",
  518: "I'm a kid who can do things, you know",
  537: "It's just that I'm a little bit limited",
  561: "But that doesn't make me an idiot",
  662: 'Even if I get everything wrong',
  686: 'Tomorrow will surely come',
  713: "When morning comes,\nI'm full of pep that day too",
  733: 'My turn begins!',
  760: '*Chi, chi, Chilmil*, full of pep today too',
  763: '*Chi, chi, Chilmil*, powdered mi•k?',
};

/** The English text of each Japanese text, by character id. */
const TEXTS: Record<number, Fit> = {
  // the note of the first scenes
  71: { en: '* This work is fiction. It has nothing at all to do with real people, groups or events.', w: 340, type: { font: ROUND } },
  // the X over the second guess
  83: { en: "It's not.", type: SERIF, w: 60 },
  // opening credits (the small heads over the names: two glyphs of Japanese, more width for the English, a smaller
  // em than the names)
  127: { en: 'Original Work', type: PEN_SMALL, w: 110, size: 13 },
  128: { en: 'Team Shanghai Alice', type: PEN },
  129: { en: 'Original Song', type: PEN_SMALL, w: 110, size: 13 },
  130: { en: 'Tomboyish Girl in Love\n(Embodiment of Scarlet Devil)', type: PEN, h: 32 },
  131: { en: 'Lyrics & Arrangement', type: PEN_SMALL, w: 150, size: 13 },
  133: { en: 'Vocals', type: PEN_SMALL, w: 60, size: 13 },
  134: { en: 'Akiha Aizora', type: PEN },
  135: { en: 'Voice Cast', type: PEN_SMALL, w: 90, size: 13 },
  136: { en: 'Movie', type: PEN_SMALL, w: 60, size: 13 },
  // the game over screen (twice) and the replay screen
  270: { en: 'Beaten to Bits', type: SERIF },
  271: { en: 'Continue and try again', type: SERIF },
  272: { en: 'Return to the title', type: SERIF },
  273: { en: 'Save the replay', type: SERIF },
  274: { en: 'Start over from the top', type: SERIF },
  286: { en: 'Continue and try again', type: SERIF },
  287: { en: 'Return to the title', type: SERIF },
  // the spell card names: they end at the right edge of the banner and may reach left over the picture
  301: { en: '“Resurrection”', type: SIGN, w: 200, align: 'right' },
  308: { en: 'Touhou\n  Something\n    Somethingelse', type: BRUSH, align: 'left' },
  345: { en: 'Divine Spirit “Fantasy Seal”', type: SIGN, w: 300, align: 'right' },
  378: { en: 'Lactoferrin', type: { font: HEAVY } },
  380: { en: 'Lactoferrin', type: { font: HEAVY } },
  384: { en: "Inside Cirno's brain", type: { font: POP } },
  394: { en: 'Frost Sign “Frost Columns -Lunatic-”', type: SIGN, w: 330, align: 'right' },
  404: { en: 'Ice Sign “Icicle Fall -Easy-”', type: SIGN, w: 300, align: 'right' },
  461: { en: 'Now long ago, there was one they called the Fool.', type: SERIF },
  487: { en: 'But the interest and fees\nare on you guys', type: SIGN },
  503: {
    en: '1. 1P player\n2. Current score\n3. Life\n4. Combo box\n    Hits now / spell points\n5. Charge gauge\n6. Card attack level now\n7. Boss card attack level now\n8. Lives (story mode only)\n9. Idiot',
    align: 'left', type: { font: POP },
  },
  522: {
    en: [
      'Go for it, go for it, you can, you can,',
      'you can for sure! Go for it, you can',
      "do more! You can, it's all in your head!",
      "Go for it, go for it, right there, don't",
      'give up there! Go for it for sure! Be',
      'active, be positive, go for it, go for it,',
      'even Cirno is giving it her all!!',
    ].join('\n'),
    align: 'left', type: SHOUT,
  },
  // the math test
  623: { en: 'Math', type: SERIF },
  624: { en: 'Skill Test', type: SERIF },
  625: { en: 'Name', type: SERIF },
  626: { en: 'Score', type: SERIF },
  627: { en: '1. Write the right number in each box.', type: SERIF },
  635: { en: '2. Write the right number in each box.', type: SERIF },
  685: { en: 'The half-baked eternal night you made...\nI will shatter it all with my power over eternity.', type: PEN },
  758: { en: 'My turn\nforever!!', type: SHOUT },
  // the end card
  829: { en: 'Touhou Taimayaku Promotional Movie' },
  830: { en: 'Akiha Aizora\nMiYAMO\nMiYAMO\nMiYAMO\nKagi\nConagusuri', align: 'left' },
  831: { en: 'Vocals:\nVoice:\nLyrics:\nArrangement:\nAnimation:\nPlanning, Production:', align: 'right' },
  832: { en: 'To the Taimayaku special page' },
  836: { en: 'Replay' },
};

const GREY: Rgba = [51, 51, 51, 255], BLACK: Rgba = [0, 0, 0, 255], WHITE: Rgba = [255, 255, 255, 255], RED: Rgba = [255, 0, 0, 255];

const REVEALS: Reveal[] = [
  // the speech bubble: "I know! Morinaga Milk is Glico, right?" (with the marks over a glyph of each name)
  {
    from: 225, to: 327, under: [87], members: [44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66],
    drop: [54], total: 24, depth: 27, area: [-1742, -1259, 2014, 577], en: 'I know this one!\nMorin•ga Milk is\nGl•co, right?', size: 27,
    colors: [GREY], align: 'left', type: PEN,
  },
  {
    from: 328, to: 414, under: [87], members: [44, 45, 46, 47, 48, 60, 66, 72, 73, 74, 75, 76, 77, 78], total: 15, depth: 16,
    area: [-1742, -1024, 1967, 174], en: "Huh~? It isn't?\nI didn't know that!", size: 27, colors: [GREY], align: 'left', type: PEN,
  },
  {
    from: 419, to: 493, under: [87, 13], members: [93, 94, 95, 96, 97, 98, 99, 100, 101, 102], total: 11, depth: 12,
    area: [-2862, -359, 2779, 426], en: 'Then what IS it~??', size: 40, colors: [BLACK], type: SHOUT,
  },
  // "Whoever says idiot is the idiot, you idiot!!", in big glyphs that come one by one
  {
    from: 2412, to: 2474, under: [], members: [567, 570, 573, 576, 579, 582, 585, 588, 591, 594, 597, 600, 603, 606, 609, 612, 615, 618, 619],
    total: 19, depth: 172, area: [6100, 1078, 10150, 6597], en: 'Whoever\nsays "idiot"\nis the idiot,\nyou\nIDIOT!!', size: 34,
    colors: [BLACK, BLACK, BLACK, RED, RED], type: SHOUT, big: { lineScale: [1.15, 1, 1, 1.15, 1.6], lead: 42 }, rest: 1078,
  },
  // "Dawn is right there-" and the cry that cuts it off
  {
    from: 2593, to: 2645, under: [], members: [691, 692, 693, 694, 696, 697, 700, 701], total: 8, depth: 173,
    area: [919, 5515, 4295, 6009], en: 'Dawn is right', size: 27, colors: [WHITE], align: 'left', type: PEN,
  },
  {
    from: 2605, to: 2645, under: [], members: [703, 704, 705, 706, 707], total: 5, depth: 165,
    area: [4400, 5381, 6900, 6017], en: 'there-GKH!?', size: 36, colors: [RED], align: 'left', type: BRUSH,
  },
];

/** The ranking board that scrolls by at 70 s (shape 491 in sprite 492): its Japanese glyphs are paths 0 (pink rows)
 *  and 1 (purple rows). Row k has its title at the top (y -350 + 90 k px) and "No. 1" under it, with the gold 1 of
 *  the shape at x 7..25. The last two titles make a pun on ⑨ (kyuu) and 急 (kyuu, "sudden"). */
const RANKING = 491;
const RANKS = [
  'Dimmest Touhou Character Ranking',
  "Can't Solve a Riddle Ranking",
  'Frog Cooking Skills Ranking',
  'Even ZUN Calls Her an Idiot Ranking',
  "Touhou Character You'd Want as a Daughter Ranking",
  "Keine-sensei's Biggest Headache Ranking",
  '“The Ball Came Out of Nowhere” Ranking',
  '“Water out of nowhere?” “So sudden!”',
];
const PINK: Rgba = [204, 0, 102, 255], PURPLE: Rgba = [102, 0, 153, 255];

/** Big white words with a blue edge behind Cirno (元気 in shape 19, 完成 in shape 455): the paths of the glyphs (0, 1)
 *  go, and the English word lies on the line of the glyphs: its centre (px, in the space of the shape), its turn
 *  (degrees), its em and its greatest width. */
const BIG_WORDS: { shape: number; en: string; x: number; y: number; turn: number; size: number; width: number }[] = [
  { shape: 19, en: 'ENERGY!', x: -130, y: 40, turn: 19, size: 120, width: 350 },
  { shape: 455, en: 'DONE!', x: -215, y: 45, turn: 30, size: 150, width: 380 },
];
/** The heavy white letters and their thick blue edge. */
const BIG_STYLE = { font: HEAVY, face: WHITE, edges: [{ px: 12, paint: [70, 88, 170, 255] as Rgba }] };
/** The milk can and the box of the shot before 完成 stay on the stage under the glyphs, which hide them. The English
 *  word has gaps between its letters, so the mod removes them while the glyphs are at rest. */
const UNDER_DONE = { from: 1916, to: 1933, chars: new Set([448, 449, 450, 453, 454]) };

/** The logo チルミルチルノ (shape 138): blue letters on a blue arrow with a gradient from light to dark blue, white
 *  lines in the letters and "Chirumiru" and "Cirno" on the arrow. The English logo is the arrow in the gradient of the
 *  movie and CHIRUMIRU CIRNO over it, slanted, with a white edge. Px, in the space of the shape. */
const LOGO = 138;
const LOGO_BAR = { x0: -250, x1: 228, half: 6, tip: 251, headHalf: 17 };
/** The letters: a gradient from light to dark blue as the bar has, a white edge and a thin dark blue rim. The letters
 *  go up and down as the katakana of the movie do. */
const LOGO_WORD: LetterStyle = {
  font: POP, size: 80, width: 410, slant: 0.18,
  face: { stops: [[0, [150, 195, 255, 255]], [0.55, [70, 120, 235, 255]], [1, [30, 55, 185, 255]]] },
  edges: [{ px: 5, paint: [30, 55, 160, 255] }, { px: 3.5, paint: WHITE }],
  each: (i) => ({ dy: [0, -6, 4, -3, 6, -5, 2, 5, -4, 0, -6, 4, -2, 5][i % 14]!, scale: i % 3 === 1 ? 1.12 : 1 }),
};

/** The sign of the TV shop (shape 479): テレビショッピング under KORIN (the contours below y 55 px). */
const SHOP = 479;
/** The cyan letters with a white edge and a thin grey rim, centred on (x, y) px of the shape. */
const SHOP_WORDS = { en: 'TV SHOPPING', x: 0, y: 72 };
const SHOP_STYLE: LetterStyle = {
  font: POP, size: 34, width: 205, slant: 0.12, face: [51, 204, 255, 255],
  edges: [{ px: 4.5, paint: [160, 160, 160, 255] }, { px: 3.5, paint: WHITE }],
};

/** Bitmaps with Japanese words: patches with the bitmap of a blank part of it (`from`, px of the bitmap) cover the
 *  words (`box`), and English words go in their place (`at`: the centre of the line, px of the bitmap). `blur` softens
 *  the edges of the patches. A patch with a `color` is that plain colour. */
interface Patch { box: [number, number, number, number]; from?: [number, number]; color?: Rgba }
interface Label { en: string; at: [number, number]; size: number; color: Rgba; width?: number; edge?: Rgba; edgePx?: number; pop?: boolean; bounce?: boolean }
interface Paper { shape: number; bitmap: number; cleanBitmap?: { width: number; height: number; file: string }; patches: Patch[]; labels: Label[]; blur: number }
const INK: Rgba = [25, 25, 25, 255], SEAL: Rgba = [220, 0, 0, 255];
const PAPERS: Paper[] = [
  // the old scroll of the "fool": the names by the animals and people
  {
    shape: 457, bitmap: 456, blur: 1,
    patches: [
      { box: [16, 48, 47, 128], from: [262, 40] }, { box: [163, 42, 190, 136], from: [300, 40] },
      { box: [152, 172, 193, 268], from: [262, 140] }, { box: [457, 112, 489, 186], from: [520, 40] },
      { box: [6, 284, 36, 351], from: [300, 140] },
    ],
    labels: [
      { en: 'Aya', at: [32, 90], size: 15, color: INK }, { en: 'Mystia', at: [176, 90], size: 15, color: INK },
      { en: 'Fool', at: [172, 222], size: 20, color: SEAL }, { en: 'Kaguya', at: [473, 150], size: 15, color: INK },
      { en: 'Inaba', at: [29, 318], size: 14, color: INK },
    ],
  },
  // the milk can: uses clean text-removed bitmap (22_clean.png) + stylized POP lettering matching the original packaging
  {
    shape: 23, bitmap: 22, blur: 0,
    cleanBitmap: { width: 735, height: 1059, file: 'bitmaps/22_clean.png' },
    patches: [],
    labels: [
      { en: 'Power-Up Milk', at: [385, 84], size: 42, color: [60, 150, 225, 255], width: 420, edge: [255, 255, 255, 255], edgePx: 3.5, pop: true },
      { en: 'CHIRUMIRU', at: [365, 212], size: 120, color: [55, 195, 245, 255], width: 610, edge: [255, 255, 255, 255], edgePx: 7, pop: true, bounce: true },
      { en: '"I\'m the strongest!"', at: [148, 668], size: 26, color: [70, 95, 200, 255], width: 265, edge: [255, 255, 255, 255], edgePx: 2.5, pop: true },
      { en: '100 billion µg', at: [148, 722], size: 30, color: [70, 95, 200, 255], width: 265, edge: [255, 255, 255, 255], edgePx: 2.5, pop: true },
      { en: 'of it inside', at: [148, 774], size: 30, color: [70, 95, 200, 255], width: 265, edge: [255, 255, 255, 255], edgePx: 2.5, pop: true },
      { en: 'Contents: as much as you are kind', at: [268, 984], size: 24, color: [20, 30, 120, 255], width: 310, pop: true },
    ],
  },
  // the small milk can of the TV shop: clean text-removed bitmap (451_clean.png) + stylized POP lettering
  {
    shape: 452, bitmap: 451, blur: 0,
    cleanBitmap: { width: 200, height: 240, file: 'bitmaps/451_clean.png' },
    patches: [],
    labels: [
      { en: 'Power-Up Milk', at: [100, 30], size: 10, color: [60, 150, 225, 255], width: 100, edge: [255, 255, 255, 255], edgePx: 1, pop: true },
      { en: 'CHIRUMIRU', at: [98, 56], size: 30, color: [55, 195, 245, 255], width: 138, edge: [255, 255, 255, 255], edgePx: 2, pop: true, bounce: true },
      { en: '"I\'m the strongest!"', at: [44, 142], size: 7, color: [70, 95, 200, 255], width: 34, edge: [255, 255, 255, 255], edgePx: 0.8, pop: true },
      { en: '100 billion µg', at: [49, 154], size: 8, color: [70, 95, 200, 255], width: 44, edge: [255, 255, 255, 255], edgePx: 0.8, pop: true },
      { en: 'of it inside', at: [49, 165], size: 8, color: [70, 95, 200, 255], width: 44, edge: [255, 255, 255, 255], edgePx: 0.8, pop: true },
      { en: 'Contents: as much as you are kind', at: [78, 214], size: 6, color: [20, 30, 120, 255], width: 60, pop: true },
    ],
  },
];

/** A reveal, ready: its English text with 1..total glyph objects on screen (`steps[k - 1]`). */
interface Ready { r: Reveal; members: ReadonlySet<number>; all: ReadonlySet<number>; steps: Instance[] }

/** The big red "9.バカ" (text 509) at 73 s. */
const IDIOT = 509;
/** The white 最強 on red at 61 s (shape 428, after "Fe", "Mineral", "Vitamin C"): glyphs as one fill path, ±127 x ±62 px
 *  about the origin. Its sprite zooms in to scale 1. */
const STRONGEST = 428;

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'chirumiru',
  load: (define, doc) => {
    const defined = new Map<Font, Font>();
    const fonts = (f: Font) => {
      let d = defined.get(f);
      if (!d) defined.set(f, d = define(f));
      return d;
    };
    const font = fonts(POP);
    const swaps = new Map<number, number>();
    for (const [id, fit] of Object.entries(TEXTS)) swaps.set(Number(id), define(english(textOf(doc, Number(id), 'english'), fit, fonts)).id);
    for (const [id, en] of Object.entries(LYRIC)) {
      const jp = textOf(doc, Number(id), 'english');
      swaps.set(Number(id), define(subtitle(en, (jp.bounds.xmin + jp.bounds.xmax) / 40, linesOf(jp)[0]!.y / 20, SUB)).id);
    }
    // the big red "9.バカ" next to the list of the game screen: heavy letters, as heavy as the glyphs
    const idiot = textOf(doc, IDIOT, 'english'), ib = idiot.bounds;
    swaps.set(IDIOT, define(lettering('9. Idiot', {
      font: HEAVY, size: idiot.runs[0]!.height / 20, width: (ib.xmax - ib.xmin) / 20, face: idiot.runs[0]!.color,
      x: (ib.xmin + ib.xmax) / 40, y: (ib.ymin + ib.ymax) / 40,
    })).id);
    // 最強: heavy white letters, wider than the two glyphs (a long word on the red card)
    swaps.set(STRONGEST, define(lettering('THE\nSTRONGEST', {
      font: HEAVY, size: 110, width: 470, face: [255, 255, 255, 255], lineScale: [0.6, 1],
    })).id);
    // the ranking board: the shape without its glyphs, then the English rows of each colour, in the heavy round letters of the signs
    const rows = (k0: number, color: Rgba) => merge(RANKS.flatMap((en, k) => {
      if (k % 2 !== k0) return [];
      const y = -350 + 90 * k, size = Math.min(24, (24 * 432) / textWidth(en, font, 24));
      return [text(en, font, -216, y + 21, { size, color }), text('No.', font, 1, y + 64, { size: 22, color, align: 'right' })];
    }));
    const compose = composer(define, new Map([[RANKING, children([
      kid(define(subset(shapeOf(doc, RANKING, 'english'), (k) => k > 1)).id, 1),
      kid(define(rows(0, PINK)).id, 2),
      kid(define(rows(1, PURPLE)).id, 3),
    ])]]));
    const mincho = fonts(MINCHO), { cap } = metrics(mincho);
    const art = new Map<number, Map<number, Instance>>();
    for (const w of BIG_WORDS) {
      const word = lettering(w.en, { ...BIG_STYLE, size: w.size, width: w.width });
      // turned about the centre of the word, at its place
      const a = (w.turn * Math.PI) / 180;
      const matrix = { a: Math.cos(a), b: Math.sin(a), c: -Math.sin(a), d: Math.cos(a), tx: w.x * 20, ty: w.y * 20 };
      art.set(w.shape, children([
        kid(define(subset(shapeOf(doc, w.shape, 'english'), (k) => k > 1)).id, 1),
        kid(define(word).id, 2, { matrix }),
      ]));
    }
    // the logo: the arrow in the gradient of the movie, the words over it
    const logo = shapeOf(doc, LOGO, 'english');
    const b = LOGO_BAR;
    const arrow = [
      ...rect({ xmin: b.x0 * 20, ymin: -b.half * 20, xmax: b.x1 * 20, ymax: b.half * 20 }),
      // the head starts where the bar ends: contours of one path must not overlap (even-odd)
      0, b.x1 * 20, -b.headHalf * 20, 1, b.tip * 20, 0, 1, b.x1 * 20, b.headHalf * 20, 1, b.x1 * 20, -b.headHalf * 20,
    ];
    art.set(LOGO, children([
      kid(define({ ...logo, fills: [logo.fills[0]!], lines: [], paths: [{ kind: 'fill', style: 0, path: arrow }] }).id, 1),
      kid(define(lettering('CHIRUMIRU CIRNO', LOGO_WORD)).id, 2, { matrix: { a: 1, b: 0, c: 0, d: 1, tx: -400, ty: 0 } }),
    ]));
    // the TV shop: its sign without テレビショッピング, and the English words
    art.set(SHOP, children([
      kid(define(subset(shapeOf(doc, SHOP, 'english'), (_k, box) => box.ymin + box.ymax < 2200)).id, 1),
      kid(define(lettering(SHOP_WORDS.en, SHOP_STYLE)).id, 2, { matrix: { a: 1, b: 0, c: 0, d: 1, tx: SHOP_WORDS.x * 20, ty: SHOP_WORDS.y * 20 } }),
    ]));
    // the bitmaps: the shape, the patches, the English words
    for (const p of PAPERS) {
      const s = shapeOf(doc, p.shape, 'english');
      const fill = s.fills.find((x) => x.type === 'bitmap' && x.bitmap === p.bitmap);
      if (fill?.type !== 'bitmap') throw new Error(`chirumiru english: shape ${p.shape} has no fill of bitmap ${p.bitmap}`);
      const { tx, ty } = fill.matrix;
      const base: Shape = p.cleanBitmap
        ? (() => {
            const cleanId = define({ kind: 'bitmap', id: 0, ...p.cleanBitmap }).id;
            return { ...s, fills: s.fills.map((f) => (f.type === 'bitmap' && f.bitmap === p.bitmap ? { ...f, bitmap: cleanId } : f)) };
          })()
        : { ...s };
      const kids = [kid(define(base).id, 1)];
      if (p.patches.length) {
        const patches: Shape = {
          kind: 'shape', id: 0, bounds: s.bounds, lines: [],
          fills: p.patches.map((q) => (q.color
            ? { type: 'solid', color: q.color }
            : { ...fill, matrix: { ...fill.matrix, tx: tx + (q.box[0] - q.from![0]) * 20, ty: ty + (q.box[1] - q.from![1]) * 20 } })),
          paths: p.patches.map((q, k) => ({
            kind: 'fill', style: k,
            path: rect({ xmin: tx + q.box[0] * 20, ymin: ty + q.box[1] * 20, xmax: tx + q.box[2] * 20, ymax: ty + q.box[3] * 20 }),
          })),
        };
        kids.push(kid(define(patches).id, 2, { filters: [{ type: 'blur', blurX: p.blur, blurY: p.blur, passes: 1 }] }));
      }
      p.labels.forEach((l, k) => {
        if (l.pop) {
          const shape = lettering(l.en, {
            font: POP, size: l.size, width: l.width, face: l.color,
            edges: l.edge ? [{ px: l.edgePx ?? 3, paint: l.edge }] : [],
            x: (tx / 20) + l.at[0], y: (ty / 20) + l.at[1],
            ...(l.bounce ? { each: (i) => ({ dy: [0, -4, 3, -2, 4, -3, 2, -3, 2][i % 9]!, scale: i % 3 === 1 ? 1.06 : 1 }) } : {}),
          });
          kids.push(kid(define(shape).id, 3 + k));
        } else {
          const t = row([{ s: l.en, size: l.size, color: l.color }], mincho, (tx / 20) + l.at[0], (ty / 20) + l.at[1] + (cap * l.size) / 2, 'center', l.width);
          kids.push(kid(define(t).id, 3 + k, l.edge ? { filters: [glow(l.edge, 3, 16)] } : {}));
        }
      });
      art.set(p.shape, children(kids));
    }
    const drawn = composer(define, art);
    const reveals: Ready[] = REVEALS.map((r) => {
      const [x0, y0, x1, y1] = r.area;
      const ready = { r, members: new Set(r.members), all: new Set([...r.members, ...(r.drop ?? [])]) };
      if (r.big) {
        // the line of each letter gives its colour; the letters come one by one, all at the places of the whole text
        const line = r.en.split('\n').flatMap((l, k) => Array.from(l.replaceAll(' ', ''), () => k));
        const letters = letterShapes(r.en, {
          ...r.type, ...r.big, size: r.size, width: (x1 - x0) / 20, x: (x0 + x1) / 40, y: (y0 + y1) / 40, face: r.colors[0]!, faceOf: (i) => r.colors[line[i]!]!,
        });
        const steps = Array.from({ length: r.total }, (_, k) =>
          object({ char: define(joinShapes(letters.slice(0, Math.ceil(((k + 1) / r.total) * letters.length)))).id, depth: r.depth }));
        return { ...ready, steps };
      }
      const { t, lines } = layout(r.en, fonts(r.type.font), { xmin: x0, ymin: y0, xmax: x1, ymax: y1 }, r.size, r.align ?? 'center', r.colors, null);
      const steps = revealSteps(t, lines, r.total).map((s) => object({ char: define(typed(s, r.type)).id, depth: r.depth }));
      return { ...ready, steps };
    });
    return (tick, f) => {
      f.swap(swaps);
      compose(f);
      drawn(f);
      if (tick >= UNDER_DONE.from && tick <= UNDER_DONE.to) f.remove({ char: UNDER_DONE.chars });
      // the English text fades and glows as the glyphs do
      for (const { r, members, all, steps } of reveals) {
        if (tick < r.from || tick > r.to) continue;
        const path = [...r.under, r.depth], glyph = r.rest === undefined ? undefined : f.at(path);
        const shake = glyph && members.has(glyph.char) ? glyph.matrix.ty - r.rest! : 0;
        reveal(f, r.under, members, all, steps, true);
        if (shake) f.edit({ path }, (c) => { c.matrix = { ...c.matrix, ty: c.matrix.ty + shake }; });
      }
    };
  },
});
