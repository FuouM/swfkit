// Overdrive in English. Most Japanese words of this movie are shapes, not texts: the lyric lines, the captions of the
// ad, the title card, the credits. The mod gives each Japanese text and each shape of Japanese words an English text in
// its place (it swaps the character, so the English text has the place, motion, colour transform and frames of the
// Japanese one). Shapes that hold words and art (the title card, the bars with the stomps, the formula of the ad)
// become a sprite with the art and the English text. The title of the original song shows glyph by glyph: each
// glyph shape gets a part of the English title at its last place.
// The translations are by the author of this mod.
import type { Filter, Font, Rect, Rgba, Shape, StaticText, TextRun } from '../../src/format/doc';
import { IDENTITY } from '../../src/format/reader';
import { defineMod, text, textWidth } from '../../src/mod';
import type { Instance } from '../../src/play';
import { CUTE } from '../fonts/cute';
import { HAND } from '../fonts/hand';
import { HEAVY } from '../fonts/heavy';
import { MARKER } from '../fonts/marker';
import { ROUND } from '../fonts/round';
import { POP } from '../fonts/pop';
import { fontsOf, joinShapes, lettering, letterShapes, restyle, type LetterStyle } from '../letter';
import { subtitle } from '../sub';
import { LYRIC, SUB } from './sub';
import { children, circle, composer, glow, growBox, inPlace, kid, layout, linesOf, merge, rect, shapeOf, solid, subset, textOf, type Align } from '../kit';

const DARK: Rgba = [83, 80, 90, 255], RED: Rgba = [255, 0, 0, 255], WHITE: Rgba = [255, 255, 255, 255];
const PINK: Rgba = [255, 102, 102, 255], BOARD: Rgba = [88, 101, 137, 255], STRIP: Rgba = [168, 166, 174, 255];
const HALF: Rgba = [83, 80, 90, 128];

/** How an English text takes the place of a Japanese static text. All sizes in stage px. */
interface Fit {
  en: string;
  /** The runs of the Japanese text that stay (arrows, notes, English words). */
  keep?: number[];
  /** The box of the English text (twips, the space of the text); default: the box of the replaced runs. */
  area?: [number, number, number, number];
  /** The box grows to at least this width and height (see `grow`). */
  w?: number;
  h?: number;
  /** The largest em. Default: the em of the Japanese text. */
  size?: number;
  /** Default: center. */
  align?: Align;
  colors?: Rgba[];
  filters?: Filter[];
  /** The font (default: `POP`, for the heavy pop letters of the movie), and the weight that its strokes get (px). */
  font?: Font;
  bold?: number;
}

/** The English text of each Japanese static text, by character id. */
const TEXTS: Record<number, Fit> = {
  // the notes above the stage (transparent)
  27: {
    en: [
      'A promotional Flash movie of the Touhou Project',
      'arrange CD "Touhou Tsukitourou".',
      'Flash: locker room production',
      'Music: IOSYS',
      'Original work: Team Shanghai Alice',
    ].join('\n'),
    align: 'left',
  },
  // the note on red eyes
  165: {
    en: [
      'The colour of the eyes differs with the amount of melanin pigment.',
      'By the amount of pigment, eyes look blue < green < brown < black.',
      'When a pigment disorder leaves very little pigment, the blood shows through',
      'and the eyes are red. This is also why white rabbits have red eyes. (Wikipedia)',
    ].join('\n'),
    align: 'left', font: ROUND, bold: 0.12,
  },
  // the labels with an arrow
  232: { en: 'loincloth', keep: [0], filters: [glow(DARK, 1, 3)] },
  242: { en: 'Udongein', keep: [0], filters: [glow(DARK, 1, 3)] },
  // the speech bubble
  248: { en: 'Udongeiiin~', font: CUTE, bold: 0.35 },
  // the manga panel (vertical Japanese lines)
  // an old net joke with 初月 in it; the song sings it as 初月イージモード, so the English says easy mode
  299: { en: 'Ehh, no way!\nStill on easy?', area: [-400, 0, 800, 820] },
  // the em of the words over the bitmap of the same panel in the game screen (`MANGA_WORDS`), so the words keep their
  // size; the laugh stays inside the left edge of the panel
  306: { en: 'Ew,\ngross~', w: 52, size: 11 },
  310: { en: "Easy mode's only OK till grade school, right~", w: 58, size: 11 },
  314: { en: 'Kyaha\nhahaha', w: 48, size: 11 },
  // the maker on the box of the medicine
  397: { en: 'Hourai Pharma', font: ROUND },
  // the end screen
  585: { en: 'Stops at the Sore Spot and Melts at Once ~ Lunatic Udongein', keep: [0], align: 'left', font: HEAVY },
  587: { en: 'Touhou Tsukitourou', keep: [0, 1], w: 130, align: 'left', font: HEAVY },
  593: { en: '"Touhou Tsukitourou" info page', keep: [1], w: 220, align: 'left', font: HEAVY },
};

/** How an English text takes the place of a shape of Japanese words: in the box of the shape. */
interface ShapeFit {
  en: string;
  color: Rgba;
  /** Default: the height of the shape. */
  size?: number;
  w?: number;
  h?: number;
  /** The box gets narrower by this many px on each side: a gap to the words of the next shape on the same line. */
  inset?: number;
  align?: Align;
  filters?: Filter[];
  /** Lettering in place of a text, centred in the box and shrunk to its width (`color` is its face). */
  look?: Look;
}

/** The look of a lettering: a style without its size, place and face. */
type Look = Omit<LetterStyle, 'size' | 'width' | 'x' | 'y' | 'face' | 'align'>;
/** Most words of the movie are in a heavy gothic: dark with a white edge, white with a red edge, or plain. */
const HEAVY_WHITE: Look = { font: HEAVY, edges: [{ px: 3, paint: WHITE }] };
const HEAVY_RED: Look = { font: HEAVY, wordSpace: 0.35, edges: [{ px: 2.5, paint: RED }] };
const HEAVY_PLAIN: Look = { font: HEAVY };

const SHAPES: Record<number, ShapeFit> = {
  // "Eyes are"
  152: { en: 'Eyes are', color: DARK, w: 64, look: HEAVY_WHITE },
  // うさのみみ in round hand-drawn letters
  194: { en: 'bunny ears', color: PINK, look: { font: CUTE, edges: [{ px: 3.5, paint: WHITE }, { px: 1.2, paint: PINK }] } },
  // the cry on the face of the shadow, hand-written
  364: { en: 'WORK\n!!!', color: DARK, size: 30, w: 60, look: { font: HAND, edges: [{ px: 1.2, paint: DARK }] } },
  365: { en: 'WORK\n!!!', color: DARK, size: 30, w: 60, look: { font: HAND, edges: [{ px: 1.2, paint: DARK }] } },
  // the ad: the captions, all at one em
  389: { en: 'Vasoconstrictor', color: WHITE, size: 14, w: 150, look: HEAVY_RED },
  398: { en: 'Tetrahydrozoline HCl', color: WHITE, size: 14, look: HEAVY_RED },
  399: { en: 'blended in', color: WHITE, size: 14, w: 80, look: HEAVY_RED },
  // two shapes on one line: the second slides in and stops just right of the first
  406: { en: 'Stops where it hurts,', color: WHITE, size: 14, inset: 3, look: HEAVY_RED },
  409: { en: 'melts at once,', color: WHITE, size: 14, inset: 3, look: HEAVY_RED },
  410: { en: 'and eases high fevers and more', color: WHITE, size: 14, look: HEAVY_RED },
  417: { en: 'Pain-easing', color: WHITE, size: 14, look: HEAVY_RED },
  423: { en: 'lidocaine & more:', color: WHITE, size: 14, look: HEAVY_RED },
  427: { en: '8 active ingredients', color: WHITE, size: 14, look: HEAVY_RED },
  430: { en: 'heal the sore spot', color: WHITE, size: 14, look: HEAVY_RED },
  // the ad: the white board (left column, right column)
  414: { en: '• Lidocaine', color: BOARD, align: 'left', look: HEAVY_PLAIN },
  422: { en: '• Tocopherol acetate', color: BOARD, align: 'left', look: HEAVY_PLAIN },
  425: { en: '• Tetrahydrozoline HCl', color: BOARD, align: 'left', look: HEAVY_PLAIN },
  428: { en: '• Hydrocortisone acetate', color: BOARD, align: 'left', look: HEAVY_PLAIN },
  421: { en: '• Chlorhexidine HCl', color: BOARD, align: 'right', look: HEAVY_PLAIN },
  424: { en: '• Allantoin', color: BOARD, align: 'right', look: HEAVY_PLAIN },
  426: { en: '• l-Menthol', color: BOARD, align: 'right', look: HEAVY_PLAIN },
  429: { en: '• Chlorphenamine maleate', color: BOARD, align: 'right', look: HEAVY_PLAIN },
  // the credits (each line blinks between two shapes): heavy letters with a white edge, as the credit lines in
  // English of the movie; the white edge of the Japanese words under them goes (`CREDIT_EDGES`)
  517: { en: 'Stops at the Sore Spot and Melts at Once ~ Lunatic Udongein', color: DARK, w: 420, look: HEAVY_WHITE },
  518: { en: 'Stops at the Sore Spot and Melts at Once ~ Lunatic Udongein', color: HALF, w: 420, look: HEAVY_WHITE },
  531: { en: 'Voice: miko  quim  Shachou', color: DARK, look: HEAVY_WHITE },
  532: { en: 'Voice: miko  quim  Shachou', color: HALF, look: HEAVY_WHITE },
  537: { en: 'Lyrics: Hakase with "mad" YOUNO', color: DARK, look: HEAVY_WHITE },
  539: { en: 'Lyrics: Hakase with "mad" YOUNO', color: HALF, look: HEAVY_WHITE },
  // the sound of the shot to the heart
  554: {
    en: 'KA-BLAMMM~!', color: RED, size: 70,
    look: { font: MARKER, slant: 0.1, each: (i) => ({ turn: [-6, 4, -3, 7, -5, 3, -4, 6, -2, 5, -8][i % 11]!, dy: [0, -4, 3, -2, 4, -3, 2, -5, 3, -1, 2][i % 11]! }) },
  },
};

/** The English text for the Japanese text `jp`, with the runs of `fit.keep` as they are. */
function english(jp: StaticText, fit: Fit, font: Font): StaticText {
  const m = jp.matrix;
  const kept = new Set(fit.keep ?? []);
  const replaced = jp.runs.filter((_, i) => !kept.has(i));
  // the lines of the replaced runs
  const lines = linesOf({ ...jp, runs: replaced });
  let b: Rect = jp.bounds;
  if (fit.area) b = { xmin: fit.area[0], ymin: fit.area[1], xmax: fit.area[2], ymax: fit.area[3] };
  else if (kept.size) {
    b = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity };
    for (const r of replaced) {
      const adv = r.glyphs.reduce((s, [, a]) => s + a, 0);
      b.xmin = Math.min(b.xmin, m.tx + r.x * m.a); b.xmax = Math.max(b.xmax, m.tx + (r.x + Math.max(adv, r.height)) * m.a);
      b.ymin = Math.min(b.ymin, m.ty + (r.y - r.height * 0.9) * m.d); b.ymax = Math.max(b.ymax, m.ty + (r.y + r.height * 0.2) * m.d);
    }
  }
  const t = inPlace(fit.en, font, growBox(b, fit.w, fit.h, fit.align), lines, m, { ...fit, wrap: !!fit.area });
  if (!kept.size) return t;
  const runs: TextRun[] = jp.runs.filter((_, i) => kept.has(i)).map((r) => ({ ...r, x: Math.round(m.tx + r.x * m.a), y: Math.round(m.ty + r.y * m.d), height: Math.round(r.height * m.d) }));
  return merge([{ ...jp, matrix: IDENTITY, runs }, t]);
}

/** The English text in the box of the shape `s`, or its lettering. A left- or right-aligned lettering keeps that edge
 *  of the box. */
function inShape(s: Shape, fit: ShapeFit, font: Font): StaticText | Shape {
  const grown = growBox(s.bounds, fit.w, fit.h, fit.align), inset = (fit.inset ?? 0) * 20;
  const area = { ...grown, xmin: grown.xmin + inset, xmax: grown.xmax - inset };
  const b = s.bounds, size = fit.size ?? (b.ymax - b.ymin) / 20;
  if (!fit.look) return layout(fit.en, font, area, size, fit.align ?? 'center', [fit.color], null).t;
  const style: LetterStyle = { ...fit.look, face: fit.color, size, width: (area.xmax - area.xmin) / 20, y: (area.ymin + area.ymax) / 40 };
  const w = lettering(fit.en, style).bounds;
  const half = (w.xmax - w.xmin) / 40;
  const x = fit.align === 'left' ? area.xmin / 20 + half : fit.align === 'right' ? area.xmax / 20 - half : (area.xmin + area.xmax) / 40;
  return lettering(fit.en, { ...style, x });
}

/** The title of the original song: its glyph shapes (原曲：狂気の瞳, left to right), their last x (twips, on the
 *  baseline y 121 of the glyph), and where the English title ends (stage px). */
const SONG = 'Original: Lunatic Eyes';
const SONG_GLYPHS = [135, 134, 133, 132, 131, 130, 129];
const SONG_X = [2475, 2755, 2965, 3175, 3455, 3725, 3994];
const SONG_END = 208;
const SONG_SIZE = 10;

/** The round panel of the ad: its four lines, the bottom of each (px) and the shapes that show 1..4 of them. */
const PANEL = ['It stops at the sore spot', 'and melts right away', 'and symptoms like a high fever', 'it eases, too'];
const PANEL_BOTTOM = [86, 113, 254, 277];
const PANEL_SHAPES = [434, 438, 439, 440];

/** The big words of the ad: each shape with the glyphs of 血管収縮剤 on screen (of 5) and the English of 配合!!. */
const VESSEL: [number, number, string][] = [
  [442, 1, ''], [444, 2, ''], [445, 3, ''], [446, 4, ''],
  ...[447, 448, 449, 450, 451, 452, 453, 454, 455, 456, 457].map((id): [number, number, string] => [id, 5, '']),
  [458, 5, 'Add'], [459, 5, 'Added'], [460, 5, 'Added!'], [461, 5, 'Added!!'],
  [476, 5, 'Added!!!'], [477, 5, 'Added!!!!'], [478, 5, 'Added!!!!!'], [479, 5, 'Added!!!!!!'],
];
const VASO = 'Vasoconstrictor';

/** The white edges of the Japanese credit lines (shapes under 517, 531 and 537): the English letters have their own. */
const CREDIT_EDGES = new Set([516, 530, 536]);

/** The shapes of the stomps: two black bars and どし. */
const STOMPS = [216, 217, 220, 221];

/** The manga panel behind the game screen is a bitmap (shape 318; one bitmap px is one twip of 20 at an offset of
 *  -700, -400): white boxes go over its four columns of Japanese words, with the English of the same joke in the
 *  first panel (texts 299, 310, 306) and of the laugh. Boxes in bitmap px: x0, y0, x1, y1. */
const MANGA = 318;
const MANGA_WORDS: [string, number, number, number, number][] = [
  ['Ehh, no way!\nStill on easy?', 394, 68, 452, 154],
  ["Easy mode's only OK till grade school, right~", 98, 64, 152, 227],
  ['Ew,\ngross~', 281, 250, 306, 331],
  ['Kyahaha\nhaha', 94, 249, 144, 330],
];
const INK: Rgba = [60, 60, 60, 255];

/** The box of the medicine Udongein (Eirin holds it at 80 s, shape 395) and the same box as a poster on the wall
 *  (126..131 s: 559 the box, 560 the words at its top left). The Japanese words go and English words take their
 *  place: [text, box (twips of the shape), em (px), align]. `keep`: the contours that stay (the logo, the frame). */
type Word = [string, [number, number, number, number], number, Align];
interface BoxWords { shape: number; keep: (k: number, b: Rect) => boolean; words: Word[] }
const BOX_INK: Rgba = [83, 80, 90, 255];
const BRAND: Word = ['UDONGEIN', [-1149, -170, 1149, 170], 22, 'center'];
const BLURB: Word = ['A suppository that melts gently at body temperature', [-1145, 192, 1139, 346], 6, 'center'];
const USE: Word = ['For hemorrhoids:\nswelling, pain, bleeding, itching', [-2324, -1122, -1209, -817], 7, 'left'];
const BOXES: BoxWords[] = [
  { shape: 395, keep: (k, b) => k === 1 || (b.xmin > 1900 && b.ymax < -700), words: [BRAND, BLURB, USE, ['30 tablets', [1804, 932, 2349, 1130], 9, 'right']] },
  { shape: 559, keep: (k) => k === 3 || k === 4, words: [BRAND, BLURB, ['30 tablets', [1135, 2102, 1680, 2300], 9, 'right']] },
  { shape: 560, keep: (k) => k === 1, words: [['For hemorrhoids:\nswelling, pain, bleeding, itching', [-1700, -2300, -585, -1995], 7, 'left']] },
];

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'lroom_overdrive',
  load: (define, doc) => {
    const defined = new Map<Font, Font>();
    const fonts = (f: Font) => {
      let d = defined.get(f);
      if (!d) defined.set(f, d = define(f));
      return d;
    };
    const font = fonts(POP), heavy = fonts(HEAVY);
    const swaps = new Map<number, number>();
    const edges = new Map<number, Filter[]>();
    const composed = new Map<number, Map<number, Instance>>();
    const put = (from: number, t: StaticText | Shape, filters?: Filter[]) => {
      const id = define(t).id;
      swaps.set(from, id);
      if (filters) edges.set(id, filters);
    };
    for (const [id, fit] of Object.entries(TEXTS)) {
      const t = english(textOf(doc, Number(id), 'english'), fit, fonts(fit.font ?? POP));
      put(Number(id), fit.bold ? restyle(t, fontsOf(doc), { bold: fit.bold }) : t, fit.filters);
    }
    const ears = textOf(doc, LYRIC, 'english');
    put(LYRIC, subtitle('bunny ears *bunny ears* bunny ears *bunny ears*', (ears.bounds.xmin + ears.bounds.xmax) / 40, linesOf(ears)[0]!.y / 20, SUB));
    for (const [id, fit] of Object.entries(SHAPES)) put(Number(id), inShape(shapeOf(doc, Number(id), 'english'), fit, font), fit.filters);

    // "Eyes are RED": RED in red, the left edge of the words on the left edge of 目が赤い
    const eyes = shapeOf(doc, 161, 'english').bounds;
    const eyeStyle: LetterStyle = { ...HEAVY_WHITE, size: 30, width: 112, face: DARK, faceOf: (i) => (i >= 7 ? RED : DARK), y: (eyes.ymin + eyes.ymax) / 40 };
    const eyeBox = lettering('Eyes are RED', eyeStyle).bounds;
    put(161, lettering('Eyes are RED', { ...eyeStyle, x: (eyes.xmin + (eyeBox.xmax - eyeBox.xmin) / 2) / 20 }));

    // the strips of words that scroll behind the rabbits: 8 words each, in the pale heavy letters of the movie
    for (const [id, word] of [[147, 'rabbit is'], [203, 'Udonge']] as const) {
      const b = shapeOf(doc, id, 'english').bounds, pitch = (b.xmax - b.xmin) / 160;
      // a word takes 0.78 of its place: the gap to the next word is as wide as a space
      const style: LetterStyle = { font: HEAVY, size: (b.ymax - b.ymin) / 20, width: pitch * 0.78, face: STRIP, y: (b.ymin + b.ymax) / 40 };
      put(id, joinShapes(Array.from({ length: 8 }, (_, i) => lettering(word, { ...style, x: b.xmin / 20 + pitch * (i + 0.5) }))));
    }

    // the round panel, in a hand-written font as the brush letters of the movie
    const hand = define(HAND);
    const panelSize = Math.min(17, ...PANEL.map((l) => 175 / textWidth(l, hand, 1)));
    PANEL_SHAPES.forEach((id, k) => {
      put(id, merge(PANEL.slice(0, k + 1).map((l, i) => text(l, hand, 241, PANEL_BOTTOM[i]! - 3, { size: panelSize, color: DARK, align: 'center' }))), [glow(DARK, 1, 3)]);
    });

    // the title of the original song: each glyph gets its part of the English title, at the place of that part
    const songWidth = textWidth(SONG, heavy, SONG_SIZE);
    SONG_GLYPHS.forEach((id, k) => {
      const a = Math.round((k * SONG.length) / 7), z = Math.round(((k + 1) * SONG.length) / 7);
      const x = SONG_END - songWidth + textWidth(SONG.slice(0, a), heavy, SONG_SIZE) - SONG_X[k]! / 20;
      put(id, text(SONG.slice(a, z), heavy, x, 121 / 20, { size: SONG_SIZE, color: DARK }));
    });

    // the title card: a moon of its own with the ears and the grey edge of the movie above the words
    const title = shapeOf(doc, 136, 'english');
    // the words in heavy letters, Stops in red, with the white and grey edge of the movie
    const words = lettering('Stops at the sore spot,\nand melts right away\n~ Lunatic Udongein ~', {
      font: HEAVY, size: 34, lineScale: [1, 1, 0.6], lead: 44, width: 440, y: 16, wordSpace: 0.3,
      face: DARK, faceOf: (i) => (i < 5 ? RED : DARK),
      edges: [{ px: 6, paint: [159, 157, 168, 255] }, { px: 4, paint: WHITE }],
    });
    composed.set(136, children([
      kid(define(solid([circle(0, 0, 2030)], [159, 157, 168, 255])).id, 1),
      kid(define(solid([rect({ xmin: -5000, ymin: -3200, xmax: 5000, ymax: -850 })], WHITE)).id, 2, { clip: 3 }),
      kid(define(subset(title, (k) => k === 1)).id, 3),
      kid(define(solid([circle(0, 0, 1950)], [255, 255, 153, 255])).id, 4),
      kid(define(subset(title, (k) => k >= 3 && k <= 8)).id, 5),
      kid(define(words).id, 6),
    ]));

    // the cry beside Reisen's open mouth: the letters in place of あ, over the long stroke of the movie
    const cry = shapeOf(doc, 163, 'english');
    const isCry = (k: number, b: Rect) => k === 16 && b.xmin > 2040 && b.ymax < -2100;
    const ah = subset(cry, isCry).bounds;
    put(163, joinShapes([
      subset(cry, (k, b) => !isCry(k, b)),
      lettering('Ah', { font: MARKER, size: 27, face: DARK, x: (ah.xmin + ah.xmax) / 40, y: (ah.ymin + ah.ymax) / 40 }),
    ]));

    // the stomps: the bars of the shape and STOMP in place of どし
    for (const id of STOMPS) {
      const s = shapeOf(doc, id, 'english');
      const w = subset(s, (k) => k === 1).bounds;
      const stomp = lettering('STOMP', { font: HEAVY, size: ((w.ymax - w.ymin) / 20) * 1.1, face: DARK, x: (w.xmin + w.xmax) / 40, y: (w.ymin + w.ymax) / 40 });
      composed.set(id, children([kid(define(subset(s, (k) => k === 0)).id, 1), kid(define(stomp).id, 2)]));
    }

    // the big words of the ad: the formula of the movie, English in place of 血管収縮剤 and 配合
    // the words grow letter by letter from the left edge (x -214 px): the letters of the whole word, at their places
    const left = (word: string, style: LetterStyle) => {
      const b = lettering(word, style).bounds;
      return letterShapes(word, { ...style, x: -214 + (b.xmax - b.xmin) / 40 });
    };
    const vaso = left(VASO, { font: HEAVY, size: 64, width: 428, face: DARK, y: -46 - 22 });
    const added = left('Added!!!!!!', { font: HEAVY, size: 84, width: 428, face: DARK, y: 108 - 29 });
    for (const [id, k, add] of VESSEL) {
      const formula = subset(shapeOf(doc, id, 'english'), (_, b) => (b.ymin + b.ymax) / 2 > -820 && (b.ymin + b.ymax) / 2 < 640);
      const parts = [...vaso.slice(0, Math.ceil((VASO.length * k) / 5)), ...added.slice(0, add.length)];
      const kids = [kid(define(joinShapes(parts)).id, 2)];
      if (formula.paths.length) kids.push(kid(define(formula).id, 1));
      composed.set(id, children(kids));
    }

    // the manga panel: the bitmap, white boxes over the Japanese words, the English words in them
    const manga = shapeOf(doc, MANGA, 'english');
    const boxes = MANGA_WORDS.map(([, x0, y0, x1, y1]) => ({ xmin: x0 * 20 - 700, ymin: y0 * 20 - 400, xmax: x1 * 20 - 700, ymax: y1 * 20 - 400 }));
    const mangaWords = merge(MANGA_WORDS.map(([en], i) => layout(en, font, boxes[i]!, 11, 'center', [INK], null, 0.5).t));
    composed.set(MANGA, children([
      kid(define({ ...manga }).id, 1),
      kid(define(solid(boxes.map(rect), WHITE)).id, 2),
      kid(define(mangaWords).id, 3),
    ]));

    // the medicine box and its poster: the art without the Japanese words, the English words in their boxes
    for (const bw of BOXES) {
      const kids = [kid(define(subset(shapeOf(doc, bw.shape, 'english'), bw.keep)).id, 1)];
      bw.words.forEach(([en, [x0, y0, x1, y1], size, align], i) => {
        const style: LetterStyle = { font: HEAVY, size, lead: size * 1.15, width: (x1 - x0) / 20, face: BOX_INK, align, slant: en === BRAND[0] ? 0.25 : 0, y: (y0 + y1) / 40 };
        const w = lettering(en, style).bounds;
        const half = (w.xmax - w.xmin) / 40;
        const x = align === 'left' ? x0 / 20 + half : align === 'right' ? x1 / 20 - half : (x0 + x1) / 40;
        kids.push(kid(define(lettering(en, { ...style, x })).id, 2 + i));
      });
      composed.set(bw.shape, children(kids));
    }

    const compose = composer(define, composed);
    const edged = new Set(edges.keys());
    return (_tick, f) => {
      f.remove({ char: CREDIT_EDGES });
      f.swap(swaps);
      f.edit({ char: edged }, (c) => {
        c.filters = [...(c.filters ?? []), ...edges.get(c.char)!];
      });
      compose(f);
    };
  },
});
