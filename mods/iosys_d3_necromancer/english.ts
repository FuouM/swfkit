// Heartful Necromancer in English. All texts of the movie are shapes. The mod changes these parts:
// - The lyric line gets the lettering of sub.ts.
// - The credits, in thin letters like the thin mincho of the movie (thin.ts). The logo of the circle keeps its two
//   turned tiles, with syllables in place of the characters.
// - The title. The Japanese title is a pun: "neko" (cat) in "necromancer". The English one keeps the spelling "Nekoromancer". The two
//   tails that make a heart stay behind its last letters.
// - Two notes in the art: the talisman of Reimu ("money") and the note on the hat of Minoriko ("ついで": by the way, the
//   sisters go into the fire too).
// The other words of the movie (STEP, COKKING, Flash, Replay) are Latin letters in the movie and stay. The new shapes
// take the character ids of the old ones, except the lyric line: so the `wide` mod still finds the art.
// The translations are by the author of this mod.
import type { PathData, Rgba, Shape } from '../../src/format/doc';
import { defineMod } from '../../src/mod';
import { HEAVY } from '../fonts/heavy';
import { HAND } from '../fonts/hand';
import { ROUND } from '../fonts/round';
import { mapPath, pathBox, shapeOf, solid, subpaths } from '../kit';
import { joinShapes, lettering, type LetterStyle } from '../letter';
import { subtitle } from '../sub';
import { INK, LYRICS, RED, SLOW, SUB, SUB_SLOW, WHITE } from './sub';
import { THIN } from './thin';

const WHO = 'necromancer english';

/** The talisman of Reimu: the path of its character, and the paper under it. */
const TALISMAN = { glyph: 11, fold: 163 };
const YELLOW: Rgba = [255, 242, 128, 255], ORANGE: Rgba = [239, 171, 46, 255];
/** The note on the hat, in the two shapes of the sisters (the second is `dy` px lower): the path of its
 *  glyphs, and the shaded corner of the paper under them (px). */
const NOTES = [{ id: 425, glyph: 0, dy: 0 }, { id: 427, glyph: 17, dy: 2.5 }];
const SHADE: readonly (readonly [number, number])[] = [[232.9, 85.8], [292.2, 129.7], [254.6, 183.8], [232.9, 85.8]], GREY: Rgba = [165, 165, 165, 255];

/** The lyric line, by the character of the line of the movie. `*` marks the words in the accent colour. */
const LYRIC: Record<(typeof LYRICS)[number], string> = {
  68: 'Now what is all this *racket*?',
  82: 'Has one of my *pets* been up to something again?',
  95: "Careful, you'll get *burned*!",
  106: 'When the *heat* of the underworld gets to you,',
  134: 'you come out nice and *golden brown*!',
  150: "Once you're a *corpse*,",
  161: 'I just love to *carry you away*',
  172: 'Souls go drifting, *light as air*',
  235: 'White and *see-through*,',
  250: 'no *taste* and no *smell*',
  256: 'WOW WOW WOW WOW~',
  269: 'This was once the *Hell of Blazing Fires*,',
  281: 'a *HOT* and *HELL*ish paradise',
  288: 'Come and *dance* with us',
  291: 'until your *soul* burns out—',
  305: 'They *rise again* the moment they die,',
  320: 'then go right to *pieces*',
  344: 'This place is far more *fun*',
  389: 'than any *Hell*!',
  407: 'Look, a *wheel of flame*!',
  420: "Come on, let's get it *rolling*",
  422: "While you're *still alive*,",
  435: "I'll *burn* you",
  446: 'to a *crisp*!',
  457: 'You must really like it *hot*,',
  466: "now *don't you*?",
};
/** The middle and the baseline of the line (px). */
const MIDDLE = 256, BASE = 368;

/** The letters of the credits. */
const CREDIT: LetterStyle = { font: THIN, size: 16.5, face: WHITE, bold: 0.12, tracking: 0.9 };
/** The lines of the first credits: the text, its middle (px, in the space of the shape) and its widest width. The moon
 *  is at the right of the upper lines. */
const SONG: readonly (readonly [en: string, y: number, width: number])[] = [
  ['Arranger: ARM', -108, 170], ['Lyrics: Yuuno Yoshimi', -54, 200], ['Vocals: 3L', -27, 200], ['Tatsunami Shuuichi, Ayu', 0, 230],
  ['Original song', 54, 200], ['“Corpse Voyage ~ Be of good cheer!”', 81, 330],
];

/** Shape `s` without the paths `glyphs`, with `more` on top. The movie cuts its glyphs out of their paper, so `under`
 *  fills the holes from below. */
function relettered(s: Shape, glyphs: (k: number) => boolean, under: readonly Shape[], ...more: readonly Shape[]): Shape {
  return joinShapes([...under, { ...s, paths: s.paths.filter((_p, k) => !glyphs(k)) }, ...more]);
}

/** The paper of path `k` of `s` without the holes of its glyphs: its largest contour. */
function paper(s: Shape, k: number): Shape {
  const size = (c: PathData) => { const b = pathBox(c); return (b.xmax - b.xmin) * (b.ymax - b.ymin); };
  return { ...s, lines: [], paths: [{ ...s.paths[k]!, path: subpaths(s.paths[k]!.path).reduce((a, b) => (size(b) > size(a) ? b : a)) }] };
}

/** The letters of the title: round strokes of one width, each letter a little off the line, as in the Japanese title. */
const TITLE: LetterStyle = {
  font: ROUND, size: 78, bold: 3.5, face: RED, edges: [{ px: 7.4, paint: WHITE }], tracking: 7,
  each: (i) => ({ turn: [-5, 3, -2, 4, -3, 2, 5, -4, 3, -3, 4][i % 11], dy: [2, -2, 1, -3, 2, 0, -2, 2, -1, 2, -1][i % 11] }),
};

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'iosys_d3_necromancer',
  load: (define, doc, replace) => {
    const swaps = new Map<number, number>();
    for (const id of LYRICS) if (doc.characters[id]) swaps.set(id, define(subtitle(LYRIC[id], MIDDLE, BASE, SLOW.has(id) ? SUB_SLOW : SUB)).id);
    /** Puts the new form of shape `id` in its place. */
    const redraw = (id: number, fn: (s: Shape) => Shape) => { if (doc.characters[id]) replace(id, fn(shapeOf(doc, id, WHO))); };
    redraw(41, () => joinShapes(SONG.map(([en, y, width]) => lettering(en, { ...CREDIT, y, width }))));
    // the planners: the event and the logo of the circle. Paths 1 and 4 are the papers of its two tiles, 3 and 10 their rims
    redraw(46, (s) => relettered(
      s, (k) => k !== 3 && k !== 10, [paper(s, 1), paper(s, 4)],
      lettering('Planned by', { ...CREDIT, size: 18, y: -61 }),
      lettering('Touhou Gouryuuden', { ...CREDIT, size: 25, width: 200, y: -3 }),
      lettering('MEI', { font: HEAVY, size: 18, width: 29, face: [35, 25, 22, 255], x: -71, y: 44.7, turn: -14 }),
      lettering('SOU', { font: HEAVY, size: 18, width: 27, face: WHITE, x: -33.5, y: 53, turn: 8 }),
      lettering('Potage', { font: HEAVY, size: 25, width: 100, face: WHITE, align: 'left', x: 39, y: 60 }),
    ));
    // the title: paths 0..3 are the tails
    redraw(47, (s) => relettered(
      s, (k) => k > 3, [],
      lettering('Heartful', { ...TITLE, x: 196, y: 32, width: 290, turn: -3 }),
      lettering('Nekoromancer', { ...TITLE, x: 214, y: 122, width: 420, turn: -1 }),
    ));
    // the talisman, the note
    redraw(385, (s) => {
      // under the character the paper is yellow, and orange below y 163 px
      const glyph = s.paths[TALISMAN.glyph]!.path, top = mapPath(glyph, (x, y) => [x, Math.min(y, TALISMAN.fold * 20)]);
      return relettered(s, (k) => k === TALISMAN.glyph, [solid([glyph], ORANGE), solid([top], YELLOW)],
        lettering('$', { font: HAND, size: 56, bold: 2.6, face: INK, x: 42, y: 142, turn: 13 }));
    });
    for (const { id, glyph, dy } of NOTES) {
      const shade = SHADE.flatMap(([x, y], n) => [n ? 1 : 0, Math.round(x * 20), Math.round((y + dy) * 20)]);
      redraw(id, (s) => relettered(
        s, (k) => k === glyph, [solid([s.paths[glyph]!.path], WHITE), solid([shade], GREY)],
        lettering('BTW', { font: HAND, size: 23, bold: 0.9, face: INK, x: 267, y: 128 + dy, turn: 12 }),
      ));
    }
    return (_tick, f) => f.swap(swaps);
  },
});
