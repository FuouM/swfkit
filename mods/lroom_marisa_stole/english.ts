// Marisa Stole the Precious Thing in English. The mod changes these parts of the movie:
// - The lyric line gets the lettering of sub.ts.
// - Static texts (the end card): the mod replaces the Japanese runs of a text with English runs in the
//   same font size, colour and line, and keeps the runs that are already English. The line keeps its anchor (left,
//   centre or right) and shrinks when it is wider than its box.
// - The speech bubble of the last scenes shows glyph by glyph: each glyph is an object of its own. The mod removes the
//   glyph objects and shows the English line, as many letters of it as the share of the glyphs that are on screen.
// - Japanese lyrics and a credit drawn as shapes: the mod puts an English text with an outline in place of the shape.
// - Japanese glyphs inside art (two speech bubbles of cut-ins, the name of the singer in the credits of the title): the
//   mod removes the paths or contours of the glyphs from the shape and adds an English text that moves with the shape.
// The translations are by the author of this mod.
import type { Font, Rgba, Shape, StaticText, TextRun } from '../../src/format/doc';
import { defineMod, object, text, textWidth } from '../../src/mod';
import { box } from '../../src/geom';
import { clipPlayback, type Instance } from '../../src/play';
import { HAND } from '../fonts/hand';
import { HEAVY } from '../fonts/heavy';
import { POP } from '../fonts/pop';
import { lettering, type LetterStyle } from '../letter';
import { children, composer, fontOf, kid, linesOf, reveal, revealSteps, shapeOf, subset, textOf, type Align } from '../kit';
import { subtitle } from '../sub';
import { SUB } from './sub';

const INK: Rgba = [89, 85, 110, 255], WHITE: Rgba = [255, 255, 255, 255], RED: Rgba = [217, 81, 81, 255], HEART: Rgba = [204, 0, 0, 255];

/** The English runs of a Japanese static text: `en` gives the English text of each run to replace, by run index. The
 *  line keeps its `anchor` and shrinks to `w` px (default: the width of the Japanese text). */
interface Runs {
  en: Record<number, string>;
  anchor: Align;
  w?: number;
}

/** The lyric line (root depth 371, under the picture), by the character of the line of the movie: also the parts that
 *  the song sings in English, so that all lines have one look (see sub.ts). `*` marks the words in the accent colour. */
const LYRIC: Record<number, string> = {
  378: '*Hate you, hate you* loving',
  457: "*Who? Who?* can't be alive without you",
  514: 'Why, oh why, I wonder',
  573: "*why why why why* don't I miss you a lot, forever?",
  610: "I don't know",
  648: 'any such *magic*',
  674: 'If I tell you how I feel, it will *break*',
  738: "Because I'm different",
  745: 'from you',
  755: "Don't go stealing people's *hearts* so easily, either",
};

const RUNS: Record<number, Runs> = {
  // the end card: the title, the credits and the buttons (each button has an up and an over text)
  873: { en: { 1: '  Marisa Stole the Precious Thing' }, anchor: 'center' },
  874: { en: { 4: '  Karin Fujisaki' }, anchor: 'center' },
  875: { en: { 0: '“Touhou Otome Bayashi” special page' }, anchor: 'center', w: 200 },
  876: { en: { 0: '“Touhou Otome Bayashi” special page' }, anchor: 'center', w: 200 },
  882: { en: { 1: '  Touhou Otome Bayashi' }, anchor: 'right', w: 150 },
  883: { en: { 1: '  Touhou Otome Bayashi' }, anchor: 'right', w: 150 },
  889: { en: { 0: '(Search ', 2: ' for “IOSYS” and we come up ', 4: 'rd', 5: ')' }, anchor: 'left' },
  890: { en: { 0: '(Search ', 2: ' for “IOSYS” and we come up ', 4: 'rd)' }, anchor: 'left' },
};

/** The width of the glyphs of a run (twips). */
const runWidth = (r: TextRun) => r.glyphs.reduce((s, [, a]) => s + a, 0);

/** `jp` with the English runs of `plan`. */
function retext(jp: StaticText, plan: Runs, font: Font): StaticText {
  const lines = new Map<number, number[]>();
  jp.runs.forEach((r, i) => lines.set(r.y, [...(lines.get(r.y) ?? []), i]));
  const runs: TextRun[] = [];
  const limit = (plan.w ?? (jp.bounds.xmax - jp.bounds.xmin) / 20) * 20;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const ids of lines.values()) {
    ids.sort((a, b) => jp.runs[a]!.x - jp.runs[b]!.x);
    const old = ids.map((i) => jp.runs[i]!);
    // the space between two runs stays
    const gaps = old.map((r, k) => (k + 1 < old.length ? old[k + 1]!.x - (r.x + runWidth(r)) : 0));
    const start = old[0]!.x, end = old[old.length - 1]!.x + runWidth(old[old.length - 1]!);
    const out = ids.map((i) => {
      const r = jp.runs[i]!, en = plan.en[i];
      return en === undefined ? r : { ...r, font: font.id, glyphs: text(en, font, 0, 0, { size: r.height / 20, color: r.color }).runs[0]!.glyphs };
    });
    const width = out.reduce((s, r, k) => s + runWidth(r) + gaps[k]!, 0);
    const k = Math.min(1, limit / width);
    let x = plan.anchor === 'left' ? start : plan.anchor === 'right' ? end - width * k : (start + end - width * k) / 2;
    out.forEach((r, j) => {
      const glyphs = k < 1 ? r.glyphs.map(([g, a]): [number, number] => [g, Math.round(a * k)]) : r.glyphs;
      const height = Math.round(r.height * k);
      runs.push({ ...r, x: Math.round(x), height, glyphs });
      x0 = Math.min(x0, x);
      x += runWidth({ ...r, glyphs }) + gaps[j]! * k;
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, r.y - height);
      y1 = Math.max(y1, r.y + height * 0.3);
    });
  }
  // the runs are in the space of the text matrix, the bounds in that of the character
  return { ...jp, runs, bounds: box(jp.matrix, { xmin: Math.floor(x0), xmax: Math.ceil(x1), ymin: Math.floor(y0), ymax: Math.ceil(y1) }) };
}

/** A part of a line of English text: its own colour, and its own em (px) when it is not that of the block. */
interface Seg {
  s: string;
  color: Rgba;
  size?: number;
}

/** English lines of segments: line i on the baseline `y` + i `lead` (px), placed at `x` by `align`. The text shrinks
 *  to the width `w` px. */
interface Block {
  lines: Seg[][];
  x: number;
  y: number;
  w: number;
  size: number;
  lead?: number;
  align: Align;
}

/** The text of a block, and the string of each of its runs. */
function rich(b: Block, font: Font): { t: StaticText; strs: string[] } {
  const widthOf = (line: Seg[], k: number) => line.reduce((s, g) => s + textWidth(g.s, font, (g.size ?? b.size) * k), 0);
  const k = Math.min(1, b.w / Math.max(...b.lines.map((l) => widthOf(l, 1))));
  const runs: TextRun[] = [], strs: string[] = [];
  let first: StaticText | undefined;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  b.lines.forEach((line, i) => {
    const width = widthOf(line, k);
    let x = b.align === 'left' ? b.x : b.align === 'right' ? b.x - width : b.x - width / 2;
    const y = b.y + i * (b.lead ?? b.size * 1.2);
    for (const g of line) {
      const size = (g.size ?? b.size) * k;
      const t = text(g.s, font, x, y, { size, color: g.color });
      first ??= t;
      runs.push(t.runs[0]!);
      strs.push(g.s);
      x0 = Math.min(x0, t.bounds.xmin); x1 = Math.max(x1, t.bounds.xmax);
      y0 = Math.min(y0, t.bounds.ymin); y1 = Math.max(y1, t.bounds.ymax);
      x += textWidth(g.s, font, size);
    }
  });
  return { t: { ...first!, runs, bounds: { xmin: x0, xmax: x1, ymin: y0, ymax: y1 } }, strs };
}

/** A line of the speech bubble that shows glyph by glyph. In ticks `from`..`to` the glyph objects are the root
 *  objects of the characters `members`: `total` of them at most. The English text goes to root depth `depth`. */
interface Reveal {
  from: number;
  to: number;
  members: number[];
  total: number;
  depth: number;
  block: Block;
}

const REVEALS: Reveal[] = [
  // "She went and stole something outrageous...", the line of the inspector of Lupin III about Lupin; here 奴 (no
  // gender) is Marisa, the thief of the title
  {
    from: 3227, to: 3278, members: [760, 761, 763, 765, 766, 768, 769, 771, 772, 773, 774, 775, 776, 777, 778, 779, 780], total: 21, depth: 21,
    block: { lines: [[{ s: 'She went and stole', color: INK }], [{ s: 'something outrageous...', color: INK }]], x: 266, y: 121, lead: 26, w: 180, size: 16, align: 'left' },
  },
  // "It's your heart!", with the red heart glyph
  {
    from: 3333, to: 3364, members: [792, 793, 794, 795, 796, 797, 798, 799], total: 8, depth: 20,
    block: { lines: [[{ s: "It's your ", color: INK }, { s: 'heart', color: HEART, size: 30 }, { s: '!', color: INK }]], x: 358, y: 141, w: 170, size: 16, align: 'center' },
  },
  // "...Yes!": the dots and the mark stay
  {
    from: 3396, to: 3441, members: [761, 771], total: 2, depth: 25,
    block: { lines: [[{ s: 'Yes', color: INK }]], x: 134, y: 141, w: 36, size: 16, align: 'left' },
  },
];

/** A shape of Japanese glyphs that gets an English lettering in its place, centred on its box (or at its left edge).
 *  `font`: null for the font of the movie. */
interface Lettering { en: string; style: Omit<LetterStyle, 'font'>; font: Font | null; left?: boolean }

/** The lyric lines in the shot of the straw doll: casual hand-drawn letters, white with a dark edge. A white edge
 *  makes the thin strokes of the font as heavy as the strokes of the movie. */
const HANDWRITTEN: Omit<LetterStyle, 'font'> = { size: 20, face: WHITE, edges: [{ px: 3, paint: INK }, { px: 1.2, paint: WHITE }] };

/** A pink numeral of the count, as the glyphs of the movie: a white edge and a grey shadow under it. */
const NUMERAL: Omit<LetterStyle, 'font'> = {
  size: 110, face: [255, 102, 153, 255], edges: [{ px: 16, paint: [153, 153, 153, 255], dx: 6, dy: 6 }, { px: 12, paint: WHITE }],
};

/** The parts of the second line of the straw doll (63, 67, 68): shapes of their own that come in one by one, side by
 *  side. The English parts are wider than the Japanese ones, so they make one line, centred on the Japanese line, each
 *  part at its place in it (the place of each shape on tick `LINE_TICK`, when all of them are on screen). */
const LINE = [63, 67, 68];
const LINE_TICK = 330;

const LETTERING: Record<number, Lettering> = {
  // the credit of the first shot: "Original work: Team Shanghai Alice"
  42: { en: 'Original Work\nTeam Shanghai Alice', font: null, left: true, style: { size: 13, lead: 20, align: 'left', face: INK, edges: [{ px: 2, paint: WHITE }] } },
  // "Into a straw doll, bang bang, bang bang, five-inch nails~" (the sound of the hammer is also "five sun", the old
  // length of the nails of a straw doll curse)
  60: { en: 'Into a straw doll,', font: HAND, style: HANDWRITTEN },
  63: { en: 'bang bang,', font: HAND, style: HANDWRITTEN },
  67: { en: 'bang bang,', font: HAND, style: HANDWRITTEN },
  68: { en: '5-inch nails~', font: HAND, style: HANDWRITTEN },
  // the count 壱, 弐 (formal one, two) in pink glyphs with a white edge and a grey shadow, as the glyph 1 after them
  82: { en: '1', font: null, style: NUMERAL },
  85: { en: '2', font: null, style: NUMERAL },
};

/** Japanese glyphs in a shape of art: the mod removes them from shape `shape` (the paths `paths`, or the contours
 *  inside the box `box` in twips) and adds the English `block` (px, in the space of the shape) at depth `depth` next to
 *  the shape, in the object at the depths `under`. The text moves with the shape. */
interface Patch {
  shape: number;
  under: number[];
  depth: number;
  paths?: number[];
  box?: [number, number, number, number];
  block: Block;
}

const PATCHES: Patch[] = [
  // two cut-ins with a lyric in a speech bubble: "I don't feel a thing", "It doesn't hurt" (heavy gothic filling the bubble, key word big & red)
  { shape: 313, under: [], depth: 84, paths: [2, 3], block: { lines: [[{ s: "I don't ", color: INK, size: 13 }, { s: 'feel', color: RED, size: 26 }, { s: ' a thing', color: INK, size: 13 }]], x: 99, y: -73, w: 96, size: 20, align: 'center' } },
  { shape: 314, under: [], depth: 84, paths: [2, 3], block: { lines: [[{ s: "It doesn't ", color: INK, size: 14 }, { s: 'hurt', color: RED, size: 26 }]], x: -66, y: -64, w: 94, size: 20, align: 'center' } },
  // the credits under the title: the name of the singer
  { shape: 249, under: [364], depth: 3, box: [-1050, -130, 0, 80], block: { lines: [[{ s: 'Karin Fujisaki', color: INK }]], x: -49, y: 2.5, w: 60, size: 10, align: 'left' } },
];

/** `path` without its contours that are inside `b` (twips). */
function erase(path: number[], b: [number, number, number, number]): number[] {
  const out: number[] = [];
  let start = 0, inside = true;
  const close = (end: number) => {
    if (!inside) out.push(...path.slice(start, end));
  };
  for (let k = 0; k < path.length;) {
    const n = path[k] === 2 ? 2 : 1;
    if (path[k] === 0) {
      close(k);
      start = k;
      inside = true;
    }
    for (let j = 0; j < n; j++) {
      const x = path[k + 1 + j * 2]!, y = path[k + 2 + j * 2]!;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) inside = false;
    }
    k += 1 + n * 2;
  }
  close(path.length);
  return out;
}

/** The title card of the song (shape 247): white words with a pink edge and a grey shadow over teal streaks and a
 *  star, rising to the right. The art keeps the streaks and the star (paths 1..5); the English words take the place
 *  of 魔理沙は大変なものを盗んでいきました, in lines of the same slope. Px, in the space of the shape. */
const TITLE_CARD = 247;
const TITLE_ART = (k: number) => k >= 1 && k <= 5;
const TITLE: LetterStyle = {
  font: POP, size: 34, lineScale: [0.85, 1, 1.25], lead: 40, align: 'center', turn: -11, width: 250, face: WHITE,
  edges: [{ px: 5, paint: [170, 160, 165, 255], dx: 3, dy: 3 }, { px: 5, paint: [255, 102, 153, 255] }],
};

/** A reveal, ready: its English text with 1..total glyph objects on screen (`steps[k - 1]`). */
interface Ready { r: Reveal; members: ReadonlySet<number>; steps: Instance[] }

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'lroom_marisa_stole',
  load: (define, doc) => {
    // the bold gothic font of the movie: it has all Latin letters
    const font = fontOf(doc, 2, 'english');
    const swaps = new Map<number, number>();
    for (const [id, plan] of Object.entries(RUNS)) swaps.set(Number(id), define(retext(textOf(doc, Number(id), 'english'), plan, font)).id);
    for (const [id, en] of Object.entries(LYRIC)) {
      const jp = textOf(doc, Number(id), 'english');
      swaps.set(Number(id), define(subtitle(en, (jp.bounds.xmin + jp.bounds.xmax) / 40, linesOf(jp)[0]!.y / 20, SUB)).id);
    }
    const letters = new Map<number, number>();
    // the parts of one line: the English width of each, the line centred on the line of the Japanese parts
    const atLine = clipPlayback(doc), shown = atLine.player.at(atLine.offset + LINE_TICK);
    const parts = LINE.map((id) => {
      const l = LETTERING[id]!, style = { ...l.style, font: l.font ?? font };
      const m = [...shown.children.values()].find((c) => c.char === id)!.matrix;
      const b = shapeOf(doc, id, 'english').bounds, w = lettering(l.en, style).bounds;
      return { id, l, style, m, b, w: w.xmax - w.xmin, jp: box(m, b) };
    });
    const gap = (parts[0]!.style.size * 20) / 3;
    const total = parts.reduce((s, p) => s + p.w, 0) + gap * (parts.length - 1);
    let left = (parts[0]!.jp.xmin + parts[parts.length - 1]!.jp.xmax) / 2 - total / 2;
    for (const p of parts) {
      const x = (left + p.w / 2 - p.m.tx) / 20;
      letters.set(p.id, define(lettering(p.l.en, { ...p.style, x, y: (p.b.ymin + p.b.ymax) / 40 })).id);
      left += p.w + gap;
    }
    for (const [id, l] of Object.entries(LETTERING)) {
      if (LINE.includes(Number(id))) continue;
      const b = shapeOf(doc, Number(id), 'english').bounds;
      const style = { ...l.style, font: l.font ?? font, y: (b.ymin + b.ymax) / 40 };
      const x = (b.xmin + b.xmax) / 40;
      // left: the left edge of the lettering on the left edge of the box
      const w = l.left ? lettering(l.en, style).bounds : null;
      letters.set(Number(id), define(lettering(l.en, { ...style, x: w ? b.xmin / 20 - w.xmin / 20 : x })).id);
    }
    const heavy = define(HEAVY);
    const patches = PATCHES.map((p) => {
      const s = shapeOf(doc, p.shape, 'english');
      const paths = s.paths.filter((_, i) => !p.paths?.includes(i)).map((d) => (p.box && d.kind === 'fill' ? { ...d, path: erase(d.path, p.box) } : d));
      const clean: Shape = { ...s, paths };
      swaps.set(p.shape, define(clean).id);
      return { p, text: object({ char: define(rich(p.block, p.shape === 249 ? font : heavy).t).id, depth: p.depth }) };
    });
    const reveals: Ready[] = REVEALS.map((r) => {
      const { t, strs } = rich(r.block, font);
      const steps = revealSteps(t, strs, r.total).map((s) => object({ char: define(s).id, depth: r.depth }));
      return { r, members: new Set(r.members), steps };
    });
    const lettered = new Set(letters.keys());
    const compose = composer(define, new Map([[TITLE_CARD, children([
      kid(define(subset(shapeOf(doc, TITLE_CARD, 'english'), TITLE_ART)).id, 1),
      kid(define(lettering('Marisa Stole\nthe Precious\nThing', TITLE)).id, 2),
    ])]]));
    return (tick, f) => {
      compose(f);
      for (const { r, members, steps } of reveals) if (tick >= r.from && tick <= r.to) reveal(f, [], members, members, steps, false);
      // the English text of a patched shape moves with it
      for (const { p, text } of patches) {
        let on: Instance | undefined;
        for (const c of f.at(p.under)?.children.values() ?? []) if (c.char === p.shape) on = c;
        if (on) f.add({ ...text, matrix: on.matrix, cx: on.cx }, p.under);
      }
      f.swap(swaps);
      f.edit({ char: lettered }, (c) => {
        c.char = letters.get(c.char)!;
      });
    };
  },
});
