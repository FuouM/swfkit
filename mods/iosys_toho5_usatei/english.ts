// Usatei in English. The movie tells a manga story in speech bubbles with vertical Japanese lines, and explains the
// names in a black panel at the right (a glossary: Kaeizuka, Ramen Dai, Tewi, Cirno). The end card has the credits.
// The glossary, the captions and the credits are static texts: the mod swaps each one for an English text with the
// place, motion, colour transform and filters of the Japanese one.
// The bubbles show their lines glyph by glyph: each glyph is a sprite of its own at the root, and the movie places a
// new set of glyph sprites on each frame. For each bubble (`BUBBLES`) the mod removes the glyph sprites and shows a
// horizontal English line in the bubble, as many letters of it as the share of the Japanese glyphs on screen.
// The translations are by the author of this mod.
import type { Filter, Font, Rgba, StaticText } from '../../src/format/doc';
import { cxMul } from '../../src/geom';
import { defineMod, object, text, textWidth } from '../../src/mod';
import type { Instance } from '../../src/play';
import { HEAVY } from '../fonts/heavy';
import { lettering, letterShapes, type LetterStyle } from '../letter';
import { children, composer, fontOf, glow, growBox, inPlace, kid, layout, linesOf, merge, revealSteps, shapeOf, subset, textOf, type Align } from '../kit';

/** How an English text takes the place of a Japanese one. All sizes in stage px. */
interface Fit {
  /** The English text. `\n` breaks a line. */
  en: string;
  /** The box of the Japanese text grows to at least this width and height, around its centre. With `h` the English
   *  text wraps in the box (else it keeps the baselines of the Japanese lines when it has as many lines). */
  w?: number;
  h?: number;
  /** Moves the box down by this many px. */
  dy?: number;
  /** The largest em. Default: the em of the Japanese text. */
  size?: number;
  /** Default: center. */
  align?: Align;
  /** Keep this many runs of the Japanese text (a mark that the font of the mod does not have) and set the English
   *  text left aligned on the x and baseline of the next run. */
  keep?: number;
}

/** A speech bubble with a line that shows glyph by glyph, in stage px. `from`..`to`: its ticks. `glyphs`: the box of
 *  its glyphs (x0, y0, x1, y1); `bubble`: the box of the bubble shape (x, y, width, height); `total`: its glyphs. */
interface Bubble {
  from: number;
  to: number;
  glyphs: [number, number, number, number];
  bubble: [number, number, number, number];
  total: number;
  en: string;
  /** The largest em of the English text. */
  size: number;
  /** The largest width of the English text. Default: as wide as the body of the bubble, and at most 25 px more than
   *  the glyph columns on each side. */
  w?: number;
}

/** The English text for the Japanese text `jp`. */
function english(jp: StaticText, fit: Fit, font: Font): StaticText {
  if (fit.keep) {
    // the kept runs, then the English text on the next run, as wide as the rest of the Japanese text at most
    const next = jp.runs[fit.keep]!;
    const room = (jp.bounds.xmax - next.x) / 20;
    const size = Math.min(next.height / 20, (next.height / 20) * room / textWidth(fit.en, font, next.height / 20));
    const t = text(fit.en, font, next.x / 20, next.y / 20, { size, color: next.color, align: 'left' });
    const runs = [...jp.runs.slice(0, fit.keep), ...t.runs];
    const b = jp.bounds, e = t.bounds;
    return { ...t, matrix: jp.matrix, runs, bounds: { xmin: Math.min(b.xmin, e.xmin), xmax: Math.max(b.xmax, e.xmax), ymin: Math.min(b.ymin, e.ymin), ymax: Math.max(b.ymax, e.ymax) } };
  }
  // the box grows about its centre also for a left- or right-aligned text
  const g = growBox(jp.bounds, fit.w, fit.h), dy = (fit.dy ?? 0) * 20;
  const area = { ...g, ymin: g.ymin + dy, ymax: g.ymax + dy };
  return inPlace(fit.en, font, area, linesOf(jp), jp.matrix, { size: fit.size, align: fit.align, wrap: !!fit.h });
}

/** The black panel at the right is 240 px wide: its texts may use most of it. */
const PANEL = 228;

/** The English text of each Japanese text, by character id. */
const TEXTS: Record<number, Fit> = {
  // the start button
  25: { en: 'Start the Movie!' },
  26: { en: 'Start the Movie!' },
  // the glossary in the black panel
  343: { en: 'Kaeizuka', w: PANEL },
  344: { en: 'Touhou Kaeizuka (Phantasmagoria of Flower View),\na game by Team Shanghai Alice.', w: PANEL, h: 24, dy: 5 },
  345: { en: 'Its main feature: 2-player versus battles.', w: PANEL, h: 13, dy: 13 },
  3012: { en: 'Nothing to brag about.', w: PANEL },
  3598: { en: 'Cash!?', w: PANEL },
  3886: { en: 'A meal?', w: PANEL },
  4260: { en: 'Ramen Dai', w: PANEL },
  4261: { en: 'A ramen shop in Kamata, Ota City, Tokyo.', w: PANEL },
  4262: { en: 'Once Ramen Jiro Kamata.\nThe portions are insanely huge.', w: PANEL, h: 24, dy: 6 },
  5174: { en: 'Mario, get a grip.', w: PANEL },
  5730: { en: 'Tewi', w: PANEL },
  5731: { en: 'That is Tewi Inaba,\na youkai rabbit swindler who lives in Eientei.', w: PANEL, h: 36, dy: 4 },
  7049: { en: 'Cirno', w: PANEL },
  7050: { en: 'A fairy who lives in the lake near\nthe Scarlet Devil Mansion.\nShe controls cold. An idiot.', w: PANEL, h: 36, dy: 4 },
  // the end card
  8421: { en: 'Touhou Suisui Shusui Promotional Movie' },
  8424: { en: 'beatMARIO, Amane', align: 'left' },
  8426: { en: 'Usatei', keep: 1 },
  8427: { en: "Touhou Kaeizuka: Lord Usa's Elemental Flag\nTouhou Eiyashou: Cinderella Cage ~ Kagome-Kagome", align: 'left' },
  8435: { en: 'Touhou Suisui Shusui Special Page' },
  8436: { en: 'Touhou Suisui Shusui Special Page' },
};

/** The speech bubbles, in the order of the movie. */
const BUBBLES: Bubble[] = [
  { from: 695, to: 774, glyphs: [343, 27, 414, 147], bubble: [306, -5, 139, 182], total: 16, en: 'Hey, wanna play Kaeizuka versus? Kaeizuka.', size: 16 },
  { from: 695, to: 774, glyphs: [95, 179, 121, 299], bubble: [62, 167, 80, 152], total: 6, en: 'Oh, sure.', size: 16 },
  { from: 778, to: 853, glyphs: [342, 40, 389, 160], bubble: [302, 18, 118, 158], total: 12, en: "I-I'm super strong, y'know.", size: 16 },
  { from: 778, to: 853, glyphs: [21, 169, 87, 309], bubble: [-12, 153, 123, 159], total: 16, en: "Just saying. I'm super strong.", size: 16 },
  {
    from: 857, to: 1002, glyphs: [347, 20, 407, 254], bubble: [322, -3, 103, 268], total: 34,
    en: "'Cause I know this guy, a senpai who's like the fifth strongest in Japan. A senpai!", size: 15,
  },
  { from: 857, to: 1002, glyphs: [12, 203, 54, 347], bubble: [-29, 182, 107, 196], total: 15, en: "At Kaeizuka! I know a senpai who's fifth strongest!", size: 15 },
  { from: 1007, to: 1070, glyphs: [328, 54, 369, 126], bubble: [315, 27, 65, 157], total: 7, en: "Sure. Let's play.", size: 15 },
  { from: 1007, to: 1070, glyphs: [30, 243, 71, 333], bubble: [12, 222, 79, 119], total: 9, en: 'What, what are we betting?', size: 15 },
  { from: 1075, to: 1088, glyphs: [363, 24, 410, 59], bubble: [272, -43, 200, 237], total: 1, en: 'Cash', size: 30 },
  { from: 1093, to: 1129, glyphs: [316, 83, 362, 183], bubble: [290, 58, 86, 154], total: 9, en: 'Uh... yeah...', size: 16 },
  { from: 1134, to: 1163, glyphs: [311, 93, 357, 193], bubble: [272, 73, 116, 139], total: 9, en: 'Oh, is that okay? Sure.', size: 16 },
  { from: 1168, to: 1214, glyphs: [330, 40, 376, 160], bubble: [301, 8, 114, 170], total: 8, en: 'A meal. Sure! A meal!', size: 16 },
  { from: 1219, to: 1315, glyphs: [326, 34, 373, 174], bubble: [300, 13, 92, 158], total: 13, en: 'Oh. Then at Ramen Dai.', size: 16 },
  { from: 1219, to: 1315, glyphs: [23, 190, 90, 330], bubble: [2, 170, 101, 170], total: 15, en: 'Chopped chashu, extra extra.', size: 16 },
  { from: 1320, to: 1354, glyphs: [27, 158, 83, 326], bubble: [-34, 83, 178, 300], total: 13, en: 'Extra extra! Extra extra—', size: 20 },
  { from: 1359, to: 1484, glyphs: [344, 89, 386, 197], bubble: [321, 77, 85, 133], total: 12, en: 'Heh, heh heh lol I gotta hold back lolol', size: 15 },
  { from: 1359, to: 1484, glyphs: [128, 146, 170, 254], bubble: [104, 135, 91, 128], total: 12, en: 'Me, get a grip lololol', size: 15 },
  { from: 1504, to: 1523, glyphs: [97, 175, 123, 275], bubble: [61, 152, 83, 135], total: 5, en: 'Oh, can I?', size: 16 },
  { from: 1528, to: 1586, glyphs: [318, 53, 385, 173], bubble: [292, 37, 122, 153], total: 18, en: "Oh, then I'll use Tewi. Tewi. Yeah.", size: 16 },
  { from: 1607, to: 1657, glyphs: [314, 40, 362, 220], bubble: [285, 20, 97, 201], total: 18, en: "Don't you use Tewi. I'm using Tewi.", size: 16 },
  { from: 1659, to: 1706, glyphs: [304, 60, 371, 180], bubble: [268, 24, 135, 192], total: 15, en: "Wh-, hey, I said don't use Tewi!", size: 16 },
  { from: 1708, to: 1830, glyphs: [309, 44, 396, 164], bubble: [210, -6, 221, 208], total: 21, en: 'Just use Cirno! You love Cirno, right?', size: 16, w: 112 },
  { from: 1708, to: 1830, glyphs: [17, 188, 104, 308], bubble: [-21, 149, 158, 194], total: 18, en: "So don't use Tewi! Hey! Hey, Tewi!!", size: 16, w: 100 },
];

const BLACK: Rgba = [0, 0, 0, 255], INK: Rgba = [51, 51, 51, 255];
/** The font of the movie (a heavy pop gothic) for all English texts. */
const MOVIE_FONT = 2;

/** Shapes with Japanese words in their art: the cards of the opening credits (dark words over big grey letters or a
 *  logo) and the last shout of the manga. `cut` names the contours of the Japanese words (path index, and the y of the
 *  centre of the contour, px); `rows`: the English rows in the boxes of those words (x0, y0, x1, y1 px, in the space
 *  of the shape; the em is at most the height of the box over its lines), in `color` (default INK) and with
 *  `filters`. Latin words stay. `ghost`: a shape with a bitmap of the card, smeared sideways, that lies on the card as
 *  it zooms in: the English card under `SMEAR` goes in its place (the bitmap has the same box as the card). */
interface Card {
  shape: number; cut: (k: number, y: number) => boolean; rows: [string, number, number, number, number][]; color?: Rgba; filters?: Filter[];
  ghost?: number;
}
/** The logo of the movie (shape 173): the running rabbit, two stripes and ウサテイ in slanted pink letters with a white
 *  edge (paths 11..13). The English logo keeps the rabbit and the stripes. Px, in the space of the shape. Over it lies
 *  an echo (shape 142): grey outlines of the stripes and of the letters, 16 px higher. */
const LOGO = 173, ECHO = 142, ECHO_DY = -16;
const ECHO_GREY: Rgba = [102, 102, 102, 255];
const LOGO_PINK: Rgba = [255, 102, 102, 255];
/** The word: heavy letters with a strong lean, centred on (0, `y`) px. The letters of the build-up have no edge; the
 *  morph that fades in and the logo have the white edge. */
const LOGO_WORD = { s: 'USATEI', y: 12 };
const LOGO_STYLE: LetterStyle = { font: HEAVY, size: 64, width: 440, slant: 0.32, tracking: 6, face: LOGO_PINK };
const LOGO_EDGED: LetterStyle = { ...LOGO_STYLE, edges: [{ px: 3, paint: [255, 255, 255, 255] }] };
/** The logo builds up at 13 s from strokes that fly in: shapes in the space of the logo, at depths 1..11 of sprite
 *  149 (the bar 100 is at three depths). By depth: ウ is 4, 9, 10, サ is 2, 6, 7, テ is 3, 8, 11, イ is 1, 5. One
 *  stroke of each letter of USATEI brings that letter (the index in USATEI), the other strokes go. Then the whole word:
 *  141 and 144 in pink, 145 a dark red copy, 1.46 times as wide. */
const LOGO_SPRITE = 149;
const LOGO_STROKE_CHARS = new Set([91, 96, 100, 104, 105, 114, 118, 122, 125]);
const LOGO_STROKES = new Map<number, number | null>([
  [4, 0], [9, null], [10, null], [2, 1], [6, null], [7, 2], [11, 3], [3, null], [8, 4], [1, 5], [5, null],
]);
const LOGO_WORDS: [number, Rgba, number][] = [[141, LOGO_PINK, 1], [144, LOGO_PINK, 1], [145, [204, 0, 0, 255], 1.46]];
/** The morph of the letters with their white edge: they fade in (alpha 0 to 1 over the ratio). */
const LOGO_FADE = 140;
/** Rows of words that fly as shots at 88..90 s, white letters with a dark edge: てゐてゐ… (8340) and うさうさ… (8344).
 *  The English rows say the same words in Latin letters, as many times as fit the row (px, in the space of the shape). */
const SHOT_ROWS: [number, string, number, number][] = [[8340, 'TEWI', 205, 13], [8344, 'USA', 183, 15]];
const SHOT_STYLE: Omit<LetterStyle, 'font'> = { size: 26, face: [255, 255, 255, 255], edges: [{ px: 2.5, paint: [51, 51, 51, 255] }] };
/** The smear of the ghost cards: a blur along x. */
const SMEAR: Filter[] = [{ type: 'blur', blurX: 24, blurY: 2, passes: 2 }];
// The quotes are ASCII: the typographic quotes of the font of the movie are full-width Japanese marks.
const CARDS: Card[] = [
  {
    shape: 58, cut: (k) => k >= 3, rows: [['Original Work', -60, -35, 60, -11], ['Team Shanghai Alice "Touhou Project"', -250, 4, 250, 35]],
    ghost: 60,
  },
  {
    shape: 61, cut: (k) => k === 1,
    rows: [['Original Songs', -70, -50, 70, -27], [`"Lord Usa's Elemental Flag"`, -220, -15, 220, 16], ['"Cinderella Cage ~ Kagome-Kagome"', -270, 20, 270, 50]],
    ghost: 63,
  },
  { shape: 65, cut: (k) => k === 1, rows: [['Planning', -40, -33, 57, -10], ['IOSYS "Touhou Suisui Shusui"', -220, 2, 220, 33]], ghost: 67 },
  // ミュージック over COOL&CREATE, フラッシュ over locker room production
  { shape: 68, cut: (k, y) => k === 7 || (k === 5 && y < -5), rows: [['Music', -204, -32, -81, -10], ['Flash', 93, -33, 195, -11]], ghost: 70 },
  // the name of the spell card over the chase, white letters with a dark edge on green leaves: 借符「大穴牟遅様の薬」
  {
    shape: 8204, cut: (k) => k >= 2, rows: [[`Loan Sign  "Lord Onamuji's Medicine"`, -100, -11, 110, 8]],
    color: [255, 255, 255, 255], filters: [glow(INK, 2, 10)],
  },
  // the other spell cards of the chase on the same leaves: 兎符「因幡の素兎」, 罠符「ピットフォール」 and
  // ドリ符「伝統と実績の金ダライ」 (ドリ: the Drifters, the comedy group of the falling washtub)
  { shape: 8194, cut: (k) => k >= 2, rows: [['Rabbit Sign  "Bare Rabbit of Inaba"', -100, -11, 110, 8]], color: [255, 255, 255, 255], filters: [glow(INK, 2, 10)] },
  { shape: 8220, cut: (k) => k >= 2, rows: [['Trap Sign  "Pitfall"', -100, -11, 110, 8]], color: [255, 255, 255, 255], filters: [glow(INK, 2, 10)] },
  { shape: 8246, cut: (k) => k >= 2, rows: [['Drifters Sign  "Tried-and-True Washtub"', -100, -11, 110, 8]], color: [255, 255, 255, 255], filters: [glow(INK, 2, 10)] },
  // the name of the spell card in the cut-in "Spell Attack": 狡兎三窟 (paths 14 and 15, a grey shadow and white
  // letters), a saying: a crafty rabbit has three burrows
  {
    shape: 8197, cut: (k) => k === 14 || k === 15, rows: [['A Crafty Rabbit', -314, 18, -130, 38], ['Has Three Burrows', -314, 39, -130, 59]],
    color: [255, 255, 255, 255],
    filters: [{ type: 'dropShadow', color: [153, 153, 153, 255], blurX: 0, blurY: 0, angle: Math.PI / 4, distance: 1.4, strength: 1, inner: false, knockout: false, hideObject: false, passes: 1 }],
  },
  // てゐ使うなってーー!!!! in two columns at the right of the panel (it shakes between two shapes)
  { shape: 5972, cut: (k) => k >= 39, rows: [["DON'T\nUSE\nTEWI\n!!!!", 140, 60, 320, 420]], color: BLACK, filters: [glow(BLACK, 3, 8)] },
  { shape: 5973, cut: (k) => k >= 33, rows: [["DON'T\nUSE\nTEWI\n!!!!", 140, 60, 320, 420]], color: BLACK, filters: [glow(BLACK, 3, 8)] },
];

/** The sound of the washtub on Tewi's head at 76 s: カーーーン in red letters with a white edge (shape 8254). */
const CLANG = 8254;
const CLANG_STYLE: LetterStyle = { font: HEAVY, size: 52, width: 310, slant: 0.2, face: [255, 0, 0, 255], edges: [{ px: 3, paint: [255, 255, 255, 255] }], y: 2 };

/** The "!!" marks after the last bubble line: the English line has them. */
const BANGS = 7955;

/** A bubble, ready: its English text with 1..total glyph sprites on screen (`steps[k - 1]`) and the box (stage px)
 *  that holds the centres of its glyphs. */
interface Ready { b: Bubble; steps: StaticText[]; zone: [number, number, number, number] }

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'iosys_toho5_usatei',
  load: (define, doc) => {
    // the pop font of the movie: it has all Latin letters
    const font = fontOf(doc, MOVIE_FONT, 'english');
    const swaps = new Map<number, number>();
    for (const [id, fit] of Object.entries(TEXTS)) swaps.set(Number(id), define(english(textOf(doc, Number(id), 'english'), fit, font)).id);
    const cards = new Map(CARDS.map((c) => {
      const words = merge(c.rows.map(([en, x0, y0, x1, y1]) =>
        layout(en, font, { xmin: x0 * 20, ymin: y0 * 20, xmax: x1 * 20, ymax: y1 * 20 }, (y1 - y0) / en.split('\n').length, 'center', [c.color ?? INK], null).t));
      const art = subset(shapeOf(doc, c.shape, 'english'), (k, b) => !c.cut(k, (b.ymin + b.ymax) / 40));
      return [c.shape, children([kid(define(art).id, 1), kid(define(words).id, 2, { filters: c.filters })])];
    }));
    for (const c of CARDS) if (c.ghost !== undefined) cards.set(c.ghost, cards.get(c.shape)!);
    cards.set(CLANG, children([kid(define(lettering('CLAAANG!', CLANG_STYLE)).id, 1)]));
    const w = LOGO_WORD;
    const at = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: w.y * 20 };
    const wordId = define(lettering(w.s, LOGO_STYLE)).id, edgedId = define(lettering(w.s, LOGO_EDGED)).id;
    // the strokes of the build-up, by depth: a letter of the word at its place in the word, or nothing
    const letterIds = letterShapes(w.s, LOGO_STYLE).map((s) => define(s).id);
    const strokeSprite = define({ kind: 'sprite', id: 0, timeline: { frames: [{ ops: [] }] } }).id;
    const strokes = new Map([...LOGO_STROKES].map(([depth, k]) => [depth, k === null ? null : children([kid(letterIds[k]!, 1, { matrix: at })])]));
    const edged = children([kid(edgedId, 1, { matrix: at })]);
    for (const [id, word, half, h] of SHOT_ROWS) {
      const size = h * 2;
      const line = word.repeat(Math.max(1, Math.floor((2 * half) / textWidth(word, font, size))));
      cards.set(id, children([kid(define(lettering(line, { ...SHOT_STYLE, font, size, width: 2 * half })).id, 1)]));
    }
    for (const [id, color, sx] of LOGO_WORDS) {
      const t = color === LOGO_PINK ? wordId : define(lettering(w.s, { ...LOGO_STYLE, face: color })).id;
      cards.set(id, children([kid(t, 1, { matrix: { ...at, a: sx } })]));
    }
    cards.set(LOGO, children([
      kid(define(subset(shapeOf(doc, LOGO, 'english'), (k) => k < 11)).id, 1),
      kid(edgedId, 2, { matrix: at }),
    ]));
    // the echo: its stripe lines (the long contours), and the outline of the word (a glow without the word)
    const outline: Filter = { type: 'glow', color: ECHO_GREY, blurX: 2, blurY: 2, strength: 16, inner: false, knockout: true, passes: 1 };
    cards.set(ECHO, children([
      kid(define(subset(shapeOf(doc, ECHO, 'english'), (_k, b) => b.xmax - b.xmin > 10000)).id, 1),
      kid(wordId, 2, { matrix: { ...at, ty: (w.y + ECHO_DY) * 20 }, filters: [outline] }),
    ]));
    const compose = composer(define, cards, new Map(CARDS.flatMap((c) => (c.ghost === undefined ? [] : [[c.ghost, SMEAR]]))));
    // the glyph sprites: one frame with one Japanese glyph; the centre of the glyph in the twips of the sprite
    const glyphs = new Map<number, { x: number; y: number }>();
    for (const c of Object.values(doc.characters)) {
      if (c.kind !== 'sprite' || c.timeline.frames.length !== 1) continue;
      let code = 0, n = 0, x = 0, y = 0;
      for (const op of c.timeline.frames[0]!.ops) {
        if (op.op !== 'place' || op.char === undefined) continue;
        const t = doc.characters[op.char];
        if (t?.kind === 'font') continue;
        if (t?.kind !== 'text') { n = 2; break; }
        for (const r of t.runs) {
          const f = doc.characters[r.font];
          for (const [g] of r.glyphs) { code = f?.kind === 'font' ? f.codes[g] ?? 0 : 0; n++; }
        }
        if (t.runs.length) { x = (t.bounds.xmin + t.bounds.xmax) / 2; y = (t.bounds.ymin + t.bounds.ymax) / 2; }
      }
      if (n === 1 && code >= 0x3000) glyphs.set(c.id, { x, y });
    }
    const glyphIds = new Set(glyphs.keys());
    const ready: Ready[] = BUBBLES.map((b) => {
      const [gx0, gy0, gx1, gy1] = b.glyphs, [, sy, , sh] = b.bubble;
      // the text box: around the glyph columns, as wide as the body of the bubble (no wider than the stage)
      const cx = (gx0 + gx1) / 2, hw = b.w ? b.w / 2 : Math.min(b.bubble[2] * 0.36, (gx1 - gx0) / 2 + 25);
      const x0 = Math.max(4, cx - hw), x1 = Math.min(636, cx + hw);
      const y0 = Math.max(gy0 - 6, sy + sh * 0.1), y1 = Math.min(gy1 + 6, sy + sh * 0.9);
      // narrow bubbles: wrap before the text gets smaller
      const { t, lines } = layout(b.en, font, { xmin: x0 * 20, ymin: y0 * 20, xmax: x1 * 20, ymax: y1 * 20 }, b.size, 'center', [BLACK], null, 1);
      const steps = revealSteps(t, lines, b.total).map((s) => define(s));
      return { b, steps, zone: [gx0 - 8, gy0 - 8, gx1 + 8, gy1 + 8] };
    });
    // the objects of the steps by step and depth (the same object on each tick)
    const objects = new Map<string, Instance>();
    const objectAt = (char: number, depth: number) => {
      const k = `${char}:${depth}`;
      let o = objects.get(k);
      if (!o) objects.set(k, (o = object({ char, depth })));
      return o;
    };
    const first = BUBBLES[0]!.from, last = BUBBLES[BUBBLES.length - 1]!.to;
    return (tick, f) => {
      f.swap(swaps);
      compose(f);
      // the strokes of the logo in its sprite on the root: letters, or nothing; the edged word that fades in
      for (const s of f.root.children.values()) {
        if (s.char !== LOGO_SPRITE) continue;
        f.edit({ under: [s.depth], char: LOGO_FADE }, (c) => {
          c.cx = cxMul(c.cx, { rm: 1, gm: 1, bm: 1, am: c.ratio / 65535, ra: 0, ga: 0, ba: 0, aa: 0 });
          c.children = new Map(edged);
          c.char = strokeSprite;
        });
        for (const [depth, kids] of strokes) {
          const path = [s.depth, depth];
          if (!LOGO_STROKE_CHARS.has(f.at(path)?.char ?? -1)) continue;
          if (!kids) { f.remove({ path }); continue; }
          f.edit({ path }, (c) => {
            c.children = new Map(kids);
            c.char = strokeSprite;
          });
        }
      }
      if (tick < first || tick > last) return;
      const live = ready.filter((r) => tick >= r.b.from && tick <= r.b.to);
      const count = live.map(() => 0), depth = live.map(() => Infinity);
      const look = live.map((): Instance | undefined => undefined);
      for (const c of f.root.children.values()) {
        const g = glyphs.get(c.char);
        if (!g || !c.visible) continue;
        const m = c.matrix;
        const x = (m.a * g.x + m.c * g.y + m.tx) / 20, y = (m.b * g.x + m.d * g.y + m.ty) / 20;
        const i = live.findIndex((r) => x >= r.zone[0] && x <= r.zone[2] && y >= r.zone[1] && y <= r.zone[3]);
        if (i < 0) continue;
        count[i]!++;
        if (c.depth < depth[i]!) { depth[i] = c.depth; look[i] = c; }
      }
      f.remove({ under: [], char: glyphIds });
      f.remove({ under: [], char: BANGS });
      live.forEach((r, i) => {
        const n = count[i]!, c = look[i];
        if (!n || !c) return;
        const o = objectAt(r.steps[Math.min(n, r.b.total) - 1]!.id, depth[i]!);
        // the English text fades and glows as the glyphs do
        f.add(c.cx || c.filters ? { ...o, cx: c.cx, filters: c.filters } : o);
      });
    };
  },
});
