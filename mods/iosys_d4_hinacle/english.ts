// Miracle∞Hinacle in English. The movie draws its texts as shapes of white pen letters: the lyric line, the credits
// (two drawings of each, so that the letters shake a little), the small line of the logo, the brush letters of the
// signs. An English shape takes the character of the Japanese one, so it keeps its place, motion, filters and frames. Only
// one lyric line is a row of static texts, one for each glyph. The translations are by the author of this mod.
import type { Font, Rgba, Shape, SwfDoc } from '../../src/format/doc';
import { defineMod, object, type Define } from '../../src/mod';
import { HAND } from '../fonts/hand';
import { HEAVY } from '../fonts/heavy';
import { MARKER } from '../fonts/marker';
import { ROUND } from '../fonts/round';
import { mapPath, shapeOf, subset } from '../kit';
import { joinShapes, lettering } from '../letter';
import { subtitle } from '../sub';
import { GLYPHS, LYRIC, SUB } from './sub';

const WHITE: Rgba = [255, 255, 255, 255], BLACK: Rgba = [0, 0, 0, 255], RED: Rgba = [252, 3, 47, 255];

/** The baseline of the lyric line (px, in its clip). */
const BASELINE = 173;
/** The lyric lines by shape id. The words in brackets are the second voice. */
const LINES: ReadonlyMap<number, string> = new Map([
  [24, 'Before you know it, the daily grind corners you'],
  [25, 'Maybe happiness just runs off, who knows where'],
  [26, "As for me, I'll take your misfortune"],
  [27, 'and work a miracle'],
  [28, "There's a start (again)   and an end (someday)"],
  [29, 'The world keeps turning, the future twirls'],
  [30, 'Past the goal (so far)   is there a road? (tell me)'],
  [31, 'In the dancing dark, Hina goes twirling'],
  [49, "Some nights you can't hold back the tears, right?"],
  [50, 'As for me, I command every misfortune'],
  [51, 'and I will heal you'],
  [52, "A new tomorrow (can't wait)   will come (for real)"],
  [53, 'The rising sun is gentle, so cheer up'],
  [54, 'Your sorrow (so heavy)   you can forget (because)'],
  [55, "I'll take it all on, and Hina goes twirling"],
  [56, 'and work a miracle'],
  [57, "There's a start (again)   and an end (someday)"],
  [58, 'Past the goal (so far)   is there a road? (tell me)'],
  [59, 'In the dancing dark, Hina goes twirling'],
]);
/** The line that is a row of static texts (`GLYPHS`), at the depths from 2 in the clip. */
const GLYPH_LINE = 'Far from the one you love, yet the stars so lovely';

/** A line of the credits: centred at x 0 on the baseline `y`, at em `size` (px). */
interface Line { en: string; y: number; size: number }
/** The credits: the ids of the two drawings and the lines. */
const CREDITS: readonly { ids: readonly [number, number]; lines: readonly Line[] }[] = [
  { ids: [98, 99], lines: [{ en: 'Planned by   Meisou Potage', y: 7, size: 21 }] },
  { ids: [101, 102], lines: [{ en: 'Animated by   locker room production', y: 7, size: 21 }] },
  {
    ids: [995, 996], lines: [
      { en: 'Song   Miracle∞Hinacle', y: -31, size: 21 },
      { en: 'from “Touhou Souyuu Shinpi”', y: -5, size: 18 },
      { en: 'Arranged by   void', y: 23, size: 15.5 },
      { en: 'Lyrics by   Yuuno Yoshimi', y: 43, size: 15.5 },
      { en: 'Sung by   3L', y: 63, size: 15.5 },
    ],
  },
  {
    ids: [999, 1000], lines: [
      { en: "Original songs   The Gods' Path ~ Dark Road", y: -31, size: 20 },
      { en: 'Dark Side of Fate', y: -2, size: 20 },
      { en: 'from “Mountain of Faith”', y: 24, size: 17 },
      { en: 'Composed by   ZUN', y: 52, size: 15.5 },
    ],
  },
  {
    ids: [1002, 1003], lines: [
      { en: 'Special thanks   ZUN (Team Shanghai Alice)', y: -31, size: 20 },
      { en: 'IOSYS', y: -2, size: 20 },
      { en: '3L', y: 27, size: 20 },
      { en: 'And You', y: 56, size: 20 },
    ],
  },
  { ids: [1005, 1006], lines: [{ en: 'Released on   “Touhou Showtime”', y: 7, size: 21 }] },
];

/** The sign ∞ of the credits, which the pen font does not have: in the first drawing of shape `id` between `x0` and `x1`
 *  on the line above `bottom`, with the baseline `y` and the em `em` of its letters (twips). */
const INFINITY = { id: 995, x0: 400, x1: 740, bottom: -640, y: -650, em: 400, space: 48 };

/** The pen font with the sign ∞ that the movie draws in its credits. */
function penFont(doc: SwfDoc): Font {
  if (!doc.characters[INFINITY.id]) return HAND;
  const { x0, x1, bottom, y, em, space } = INFINITY, k = HAND.em / em;
  const ink = subset(shapeOf(doc, INFINITY.id, 'hinacle english'), (_k, b) => b.xmin >= x0 && b.xmax <= x1 && b.ymax < bottom);
  const { xmin, xmax } = ink.bounds;
  const glyph = ink.paths.flatMap((p) => mapPath(p.path, (px, py) => [Math.round((px - xmin + space) * k), Math.round((py - y) * k)]));
  return {
    ...HAND, glyphs: [...HAND.glyphs, glyph], codes: [...HAND.codes, 0x221e],
    advances: [...HAND.advances!, Math.round((xmax - xmin + 2 * space) * k)],
  };
}

/** Drawing `n` (0 or 1) of the lines `lines` of the credits: each letter sits and leans a little differently in the two, as
 *  the hand-drawn letters of the movie do. */
function credit(lines: readonly Line[], n: number, font: Font): Shape {
  return joinShapes(lines.map((l, row) => lettering(l.en, {
    font, size: l.size, y: l.y, baseline: true, width: 480, wordSpace: 0.4, face: WHITE, bold: 0.5,
    each: (i) => {
      const k = (i * 7 + row * 5 + n * 3) % 5 - 2;
      return { dy: k * 0.16, turn: k * (n ? -0.7 : 0.7) };
    },
  })));
}

/** The signs 奉納: the shape, the path of its brush letters and the middle of the board (px). */
const SIGNS: readonly { id: number; ink: number; x: number; y: number; width: number; size: number }[] = [
  // the offering box of the shrine: a post hides the left end of the board, so the word is only as wide as 奉納
  { id: 164, ink: 1, x: 17, y: -30, width: 99, size: 48 },
  // the board of Suika
  { id: 480, ink: 2, x: 0, y: 0, width: 232, size: 90 },
];

/** The board of a sign is wider than this (twips): what is less wide in its path is a letter. */
const BOARD = 2000;

/** The logo: the path of its small line in kana, and the half width of the sign ∞ in the middle of it (twips), which stays. */
const LOGO = { id: 112, kana: 7, middle: 190 };

/** The note on the first ticks: static text 13 (three lines, centred at `x`, `y` px). */
const NOTE = { id: 13, x: 68, y: 32, en: 'Press Space to show or hide the lyrics.\nThe movie has some hidden surprises:\nclick anything that looks suspicious!' };

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'iosys_d4_hinacle',
  load: (define: Define, doc) => {
    const to = new Map<number, number>();
    const put = (id: number, make: () => Shape) => { if (doc.characters[id]) to.set(id, define(make()).id); };
    for (const [id, en] of LINES) put(id, () => subtitle(en, 0, BASELINE, SUB));
    const pen = penFont(doc);
    for (const c of CREDITS) c.ids.forEach((id, n) => put(id, () => credit(c.lines, n, pen)));
    for (const s of SIGNS) {
      put(s.id, () => joinShapes([
        // the board of the box has holes under its letters
        subset(shapeOf(doc, s.id, 'hinacle english'), (k, b) => k !== s.ink && (k !== 0 || b.xmax - b.xmin > BOARD)),
        lettering('DONATE', { font: MARKER, size: s.size, width: s.width, x: s.x, y: s.y, face: BLACK, each: (i) => ({ turn: [-3, 2, -2, 3, -1, 3][i]! }) }),
      ]));
    }
    put(LOGO.id, () => {
      const word = (en: string, x: number) => lettering(en, { font: HEAVY, size: 11.5, tracking: 8, x, y: 41.9, face: RED });
      return joinShapes([
        subset(shapeOf(doc, LOGO.id, 'hinacle english'), (k, b) => k !== LOGO.kana || (b.xmin > -LOGO.middle && b.xmax < LOGO.middle)),
        word('MIRACLE', -73), word('HINACLE', 73),
      ]);
    });
    put(NOTE.id, () => lettering(NOTE.en, { font: ROUND, size: 14.5, lead: 20.5, x: NOTE.x, y: NOTE.y, face: WHITE, bold: 0.35 }));

    const glyphs = new Set(GLYPHS);
    const glyphLine = object({ char: define(subtitle(GLYPH_LINE, 0, BASELINE, SUB)).id, depth: 2 });
    return (_tick, f) => {
      f.swap(to);
      const first = f.at([LYRIC, 2]);
      if (first && glyphs.has(first.char)) {
        f.remove({ under: [LYRIC], char: glyphs });
        f.add(glyphLine, [LYRIC]);
      }
    };
  },
});
