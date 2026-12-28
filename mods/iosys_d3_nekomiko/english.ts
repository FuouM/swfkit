// Neko Miko Reimu in English. Every Japanese text of the movie gets an English text in its place: the four lines of
// the opening, the credits, the signs and the speech bubble of the panorama shots.
// The credits show each glyph as an object of its own, and each glyph moves and squashes on its own. For those
// (`CREDITS`) the mod sets the English line where the Japanese line is and gives each glyph object the letters that
// are nearest to it: the letters then move as the glyph did. Already English parts of a line stay as they are when the
// Japanese part has room; else the whole line becomes English.
// The credit "Original work: Team Shanghai Alice" is a shape (character 41): the mod puts a text in its place.
// The translations are by the author of this mod.
import type { Filter, Font, Matrix, PlaceOp, Rect, Rgba, Shape, StaticText, SwfDoc } from '../../src/format/doc';
import { defineMod, text, textWidth } from '../../src/mod';
import { CUTE } from '../fonts/cute';
import { HAND } from '../fonts/hand';
import { HEAVY } from '../fonts/heavy';
import { MINCHO } from '../fonts/mincho';
import { POP } from '../fonts/pop';
import { joinShapes, lettering, letterShapes, type LetterStyle } from '../letter';
import { circle, glow, merge, metrics, pathBox, shapeOf, textOf } from '../kit';

/** `en` (lines split at `\n`) centred on `cx`, `cy` (px): em `size`, shrunk to `w` x `h` px. */
function centred(en: string, font: Font, cx: number, cy: number, size: number, w: number, h: number, color: Rgba): StaticText {
  const { cap, desc } = metrics(font);
  const lines = en.split('\n');
  const height = (s: number) => (lines.length - 1) * s * 1.15 + (cap + desc) * s;
  const widest = Math.max(...lines.map((l) => textWidth(l, font, size)));
  const s = Math.min(size, (size * w) / widest, (size * h) / height(size));
  return text(en, font, cx, cy - height(s) / 2 + cap * s, { size: s, color, align: 'center', leading: s * 1.15 });
}

/** `t` turned a quarter turn clockwise about its origin, then moved to `x`, `y` (twips). */
function turned(t: StaticText, x: number, y: number): StaticText {
  const b = t.bounds;
  const matrix: Matrix = { a: 0, b: 1, c: -1, d: 0, tx: x, ty: y };
  return { ...t, matrix, bounds: { xmin: x - b.ymax, xmax: x - b.ymin, ymin: y + b.xmin, ymax: y + b.xmax } };
}

/** The centre of `r` (twips) in px. */
const mid = (r: Rect) => ({ x: (r.xmin + r.xmax) / 40, y: (r.ymin + r.ymax) / 40 });

/** A line of the credits: the depths of its glyph objects (root), the English text, the em as a part of the em of the
 *  Japanese glyphs (default 1) and the widest the line may be (px). */
interface Line { depths: number[]; en: string; size?: number; w?: number }

/** The credit glyph objects that the root places on frame `frame` at the depths `from`..`to`, with their outline: one
 *  shape (character `outline`) at depth `OUTLINE_DEPTH` behind all glyphs. The mod removes the shape and gives each
 *  glyph object an outline of its own, as the glyphs of a line may change. */
interface Credit { frame: number; from: number; to: number; outline: number; lines: Line[] }

const OUTLINE_DEPTH = 9;

const CREDITS: Credit[] = [
  {
    frame: 454, from: 10, to: 25, outline: 62,
    lines: [
      { depths: [25, 24], en: 'Planning' },
      { depths: [23, 22, 21, 20, 19, 18, 17], en: 'Meiso Potage' },
      { depths: [16, 15, 14, 13, 12, 11, 10], en: '“Touhou Goryuden”' },
    ],
  },
  {
    frame: 542, from: 10, to: 57, outline: 88,
    lines: [
      { depths: [57, 56], en: 'Original Songs' },
      // the two song titles at one em: both fill the width of the stage at most, so the first (shorter) title gets less room
      { depths: [55, 54, 53, 52, 51, 50, 49, 48, 47, 46, 45, 44, 43, 42, 41, 40, 39, 38, 37, 36], en: '“Maiden’s Capriccio ~ Dream Battle”', w: 330 },
      {
        depths: [35, 34, 33, 32, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10],
        en: '“Eternal Night’s Retribution ~ Imperishable Night”',
      },
    ],
  },
  {
    frame: 633, from: 10, to: 68, outline: 130,
    lines: [
      { depths: [68, 67], en: 'Song' },
      { depths: [66, 65, 64, 63, 62, 61, 60, 59, 58], en: '“Cat Shrine Maiden Reimu”' },
      // the lyricist's name in "Lyrics : ひくら with “loving” YOUNO"
      { depths: [29, 28, 27], en: 'Hikura', w: 62 },
    ],
  },
];

/** The dark ring, white ring and dark rim of the credit glyphs. */
const OUTLINE: Filter[] = [glow([255, 255, 255, 255], 2, 12), glow([63, 44, 49, 255], 2.5, 12)];

/** A glyph object of the credits and what takes its place: a text of letters of the English line, or nothing. */
interface Slot { depth: number; char: number; to: number | null }

/** A credit, ready: the glyph objects that change and the depths of those that only get the outline. */
interface Ready { outline: number; slots: Slot[]; keep: number[] }

/** The glyph objects of `c` with their English letters. `define` adds the texts of the letters. */
function credit(c: Credit, doc: SwfDoc, font: Font, define: (t: StaticText) => StaticText): Ready {
  const ops = doc.root.frames[c.frame]!.ops;
  const out: Slot[] = [];
  for (const line of c.lines) {
    const glyphs = line.depths.map((depth) => {
      const op = ops.find((o): o is PlaceOp => o.op === 'place' && !o.move && o.depth === depth);
      const jp = op?.char === undefined ? undefined : doc.characters[op.char];
      if (!op?.matrix || jp?.kind !== 'text') throw new Error(`english: no glyph text at depth ${depth} on frame ${c.frame}`);
      const m = op.matrix, r = jp.runs[0]!;
      return {
        depth, char: jp.id, m, color: r.color,
        x0: (m.a * jp.bounds.xmin + m.tx) / 20, x1: (m.a * jp.bounds.xmax + m.tx) / 20,
        em: (r.height * m.a) / 20, base: (m.d * (jp.matrix.ty + r.y * jp.matrix.d) + m.ty) / 20,
      };
    }).sort((a, b) => a.x0 + a.x1 - b.x0 - b.x1);
    const big = glyphs.reduce((a, b) => (b.em > a.em ? b : a));
    const cx = (Math.min(...glyphs.map((g) => g.x0)) + Math.max(...glyphs.map((g) => g.x1))) / 2;
    const room = Math.min(line.w ?? Infinity, 2 * Math.min(cx - 8, 472 - cx));
    const em = big.em * (line.size ?? 1);
    const s = Math.min(em, (em * room) / textWidth(line.en, font, em));
    const letters = [...line.en];
    const left = cx - textWidth(line.en, font, s) / 2;
    const at = (k: number) => left + textWidth(letters.slice(0, k).join(''), font, s);
    // each letter goes to the glyph object with the nearest centre
    const owner = letters.map((_ch, k) => {
      const x = (at(k) + at(k + 1)) / 2;
      let best = 0;
      glyphs.forEach((g, i) => {
        if (Math.abs((g.x0 + g.x1) / 2 - x) < Math.abs((glyphs[best]!.x0 + glyphs[best]!.x1) / 2 - x)) best = i;
      });
      return best;
    });
    glyphs.forEach((g, i) => {
      let from = owner.indexOf(i), to = owner.lastIndexOf(i) + 1;
      while (from >= 0 && from < to && letters[from] === ' ') from++;
      if (from < 0 || from >= to) {
        out.push({ depth: g.depth, char: g.char, to: null });
        return;
      }
      const x = (at(from) * 20 - g.m.tx) / g.m.a / 20, y = (big.base * 20 - g.m.ty) / g.m.d / 20;
      const t = text(letters.slice(from, to).join('').trimEnd(), font, x, y, { size: s / g.m.a, color: g.color });
      out.push({ depth: g.depth, char: g.char, to: define(t).id });
    });
  }
  const changed = new Set(out.map((s) => s.depth));
  const keep: number[] = [];
  for (let d = c.from; d <= c.to; d++) if (!changed.has(d)) keep.push(d);
  return { outline: c.outline, slots: out, keep };
}

/** Lettering that takes the place of a Japanese text: centred on it, em `size` at most, shrunk to `w` px (in the space
 *  of the text), in letters like those of the text. */
interface Fit { en: string; size: number; w: number; look: Pick<LetterStyle, 'font' | 'bold' | 'turn' | 'lead' | 'tracking'> }

/** The thin caption letters of the opening. */
const CAPTION: Fit['look'] = { font: HAND, bold: 0.3, tracking: 0.02 };

const TEXTS: Record<number, Fit> = {
  // the opening, between the shots of Reimu
  30: { en: 'Do you love me?', size: 25, w: 300, look: CAPTION },
  33: { en: 'What are you doing?', size: 25, w: 300, look: CAPTION },
  37: { en: 'Drunk and swaying', size: 25, w: 300, look: CAPTION },
  39: { en: 'Staggering, of course', size: 25, w: 300, look: CAPTION },
  // the speech bubble of Sanae
  517: { en: 'Drunk', size: 36, w: 52, look: { font: HEAVY, turn: -5 } },
  // the slip on Reimu's forehead
  529: { en: 'No\nCash', size: 20, w: 29, look: { font: MINCHO, lead: 21, bold: 0.2 } },
};

/** The parts of the big text "妖怪 / 退治" (character 536), by its glyphs that are not spaces: two rows of two, left
 *  and right of Reimu. The left parts start at the left edge of their glyph, the right parts end at the right edge. */
const SLAYING = ['MON', 'STER', 'SLAY', 'ING'];
const SLAYING_BOLD = 0.35;

/** The title ねこ巫女れいむ at 36 s, on a grey moon: hand-drawn maroon letters with a white edge and a dark rim (shape
 *  252) over their dark shadow (shape 250). The English title takes the place of 252. The shadow also has the white ring
 *  and the dark rim of the moon: `moonRim` takes its place. The glyphs flash one by one in yellow, orange or blue
 *  (shapes 253..266, one glyph each): the English letters of that glyph flash in its place. Px, in the space of the
 *  shapes. */
const TITLE_ART = 252, TITLE_SHADOW = 250;
const TITLE_WORDS = 'Neko\nMIKO\nReimu';
const TITLE_DARK: Rgba = [54, 37, 43, 255], TITLE_MAROON: Rgba = [131, 46, 62, 255];
/** The thin strokes of the font made as heavy as the strokes of the glyphs: an edge of the colour of the face. */
const TITLE_BOLD = 2.4;
const TITLE_STYLE: LetterStyle = {
  font: CUTE, size: 70, lineScale: [0.7, 1.15, 0.85], lead: 64, width: 250, x: -200, y: 32, face: TITLE_MAROON,
  edges: [
    { px: 7.5, paint: TITLE_DARK, dx: 1.5, dy: 2 }, { px: 7.5, paint: TITLE_DARK }, { px: 5.5, paint: [255, 255, 255, 255] },
    { px: TITLE_BOLD, paint: TITLE_MAROON },
  ],
  // the small ねこ at the left, 女 smaller and lower than 巫, the letters a little uneven
  each: (i) => ({
    dx: i < 4 ? -40 : 0, dy: i === 6 || i === 7 ? 10 : 0, scale: i === 6 || i === 7 ? 0.8 : 1,
    turn: [-6, 4, -3, 5, -4, 3, 6, -2, -5, 3, -2, 4, -3][i]!,
  }),
};
/** The letters (by index, not counting line breaks) of each glyph, by the shapes of its flash. */
const TITLE_GLYPHS: [number[], number[]][] = [
  [[253, 260], [0, 1]], [[254, 261], [2, 3]], [[255, 262], [4, 5]], [[256, 263], [6, 7]], [[257, 264], [8, 9]], [[258, 265], [10]], [[259, 266], [11, 12]],
];

/** The shadow of the title (shape 250) without the glyphs: the white disc behind the moon (its last path) on a dark
 *  disc. In the movie the arcs of the dark outline between the glyphs have the radius `R` (twips) about the centre of
 *  the white disc; the lower copy is `DROP` lower and further right, with a line around it. */
function moonRim(shadow: Shape): Shape {
  const R = 2253, DROP = 40;
  const [drop, line, dark, white] = shadow.paths;
  if (shadow.paths.length !== 4 || line?.kind !== 'line' || white?.kind !== 'fill') throw new Error('nekomiko english: character 250 is not the shadow of the title');
  const b = pathBox(white.path);
  const cx = (b.xmin + b.xmax) / 2, cy = (b.ymin + b.ymax) / 2;
  const low = circle(cx + DROP, cy + DROP, R);
  return { ...shadow, paths: [{ ...drop!, path: low }, { ...line, path: low }, { ...dark!, path: circle(cx, cy, R) }, white] };
}

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'iosys_d3_nekomiko',
  load: (define, doc) => {
    const font = define(POP);
    const jpText = (id: number) => textOf(doc, id, 'english');
    const swaps = new Map<number, number>();
    for (const [id, fit] of Object.entries(TEXTS)) {
      const jp = jpText(Number(id));
      const c = mid(jp.bounds);
      swaps.set(jp.id, define(lettering(fit.en, { ...fit.look, size: fit.size, width: fit.w, x: c.x, y: c.y, face: jp.runs[0]!.color })).id);
    }
    // "こどもぎんこう" (Kids' Bank), down the slip of the toy money: the English text turns a quarter turn to run down it
    const bank = jpText(524), bankMid = mid(bank.bounds);
    swaps.set(bank.id, define(turned(centred("KIDS' BANK", define(HEAVY), 0, 0, 30, 200, 40, bank.runs[0]!.color), bankMid.x * 20, bankMid.y * 20)).id);
    // "妖怪退治" (monster slaying): each English part on the place of one glyph, in heavy letters as the glyphs are; the
    // parts of a row meet in the middle
    const big = jpText(536);
    const parts: Shape[] = [];
    for (const r of big.runs) {
      let x = r.x;
      for (const [g, a] of r.glyphs) {
        if (g !== 0) {
          const en = SLAYING[parts.length]!, outerLeft = parts.length % 2 === 0;
          // an edge of the same colour makes the strokes as heavy as the strokes of the glyphs
          const style = { font: HEAVY, size: r.height / 20, width: (a * 1.3) / 20, face: r.color, edges: [{ px: SLAYING_BOLD, paint: r.color }], y: (r.y - r.height * 0.42) / 20 };
          const w = lettering(en, style).bounds;
          const half = (w.xmax - w.xmin) / 40;
          parts.push(lettering(en, { ...style, x: outerLeft ? x / 20 + half : (x + a) / 20 - half }));
        }
        x += a;
      }
    }
    const slaying = define(joinShapes(parts)).id;
    // the title: the English lettering, the rim of the moon without the shadow of the glyphs, the flashes of the letters
    swaps.set(TITLE_SHADOW, define(moonRim(shapeOf(doc, TITLE_SHADOW, 'english'))).id);
    swaps.set(TITLE_ART, define(lettering(TITLE_WORDS, TITLE_STYLE)).id);
    for (const [flashes, letters] of TITLE_GLYPHS) {
      for (const id of flashes) {
        const flash = doc.characters[id];
        if (flash?.kind !== 'shape' || flash.fills[0]?.type !== 'solid') throw new Error(`nekomiko english: character ${id} is not a flash of one colour`);
        const color = flash.fills[0].color;
        const shapes = letterShapes(TITLE_WORDS, { ...TITLE_STYLE, face: color, edges: [{ px: TITLE_BOLD, paint: color }] });
        swaps.set(id, define(joinShapes(letters.map((k) => shapes[k]!))).id);
      }
    }
    // "原作 / 上海アリス幻樂団" (original work: Team Shanghai Alice), a shape: a text in the space of the shape
    const credit41 = define(merge([
      centred('Original Work', font, 0, -26, 40, 320, 40, [63, 44, 49, 255]),
      centred('Team Shanghai Alice', font, 0, 37, 40, 320, 40, [63, 44, 49, 255]),
    ])).id;
    const credits = CREDITS.map((c) => credit(c, doc, font, define));
    return (_tick, f) => {
      f.swap(swaps);
      f.edit({ path: [11], char: 41 }, (o) => {
        o.char = credit41;
        o.filters = OUTLINE;
      });
      f.edit({ path: [242], char: big.id }, (o) => {
        o.char = slaying;
      });
      for (const { outline, slots, keep } of credits) {
        const first = slots[0]!;
        if (f.at([first.depth])?.char !== first.char) continue;
        f.remove({ path: [OUTLINE_DEPTH], char: outline });
        for (const s of slots) {
          const to = s.to;
          if (to === null) f.remove({ path: [s.depth], char: s.char });
          else {
            f.edit({ path: [s.depth], char: s.char }, (o) => {
              o.char = to;
              o.filters = OUTLINE;
            });
          }
        }
        for (const d of keep) {
          f.edit({ path: [d] }, (o) => {
            o.filters = OUTLINE;
          });
        }
      }
    };
  },
});
