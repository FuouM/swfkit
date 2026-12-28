// Tools of the mods of Cirno's Perfect Math Class. The movie draws all its texts as shapes: a label is an English
// text that takes the place of the Japanese glyphs of a shape, and `strip` removes those glyphs from a shape.
import type { Filter, Font, Rect, Rgba, Shape, StaticText } from '../../src/format/doc';
import { object, type Define, type ModFrame } from '../../src/mod';
import { glow, growBox, layout, pathBox, rect, solid, subpaths, type Align } from '../kit';
import { lettering, restyle, type LetterStyle, type Paint } from '../letter';

/** The look of a label drawn as lettering (a shape of glyph outlines with edges) in place of a text. `face`: default
 *  the colour of the label. */
export type Look = Omit<LetterStyle, 'size' | 'width' | 'x' | 'y' | 'face' | 'align'> & { face?: Paint };

/** The lyric line (root depth). */
export const LYRIC = 241;
/** The switch of the lyric line (root depth), and its button "Lyric on" (depths from the root). The button covers
 *  "Lyric off" while the line is on. The `clean` mod removes it. */
export const SWITCH = 259, LYRIC_ON: readonly number[] = [SWITCH, 4];

/** The ticks of the loader at the start (the choice of quality LOW / MEDIUM / HIGH and the load bar): the mods show
 *  them black, as the tick after them. */
export const LOADER_TICKS = 3;

/** An edit that shows the loader ticks black: every object goes, and a black box covers the stage and its sides. */
export function blankLoader(define: Define): (tick: number, f: ModFrame) => void {
  const black = define(solid([rect({ xmin: -20000, ymin: -20000, xmax: 30000, ymax: 30000 })], [0, 0, 0, 255])).id;
  return (tick, f) => {
    if (tick >= LOADER_TICKS) return;
    f.remove({ under: [] });
    f.add(object({ char: black, depth: 1 }));
  };
}

/** The strips of the chorus (shape 259: ⑨ and a word, 8 times, 2199 twips apart) scroll left 6619 twips in 14 ticks
 *  and jump back every 15 ticks. The jump is not a whole number of steps of the strip, so the strip stops for a tick
 *  twice a second. The mods move it at the same speed and wrap it at 3 steps: the scroll does not stop. */
const STRIP = 259;
const STRIP_RANGES: readonly [number, number][] = [[661, 1233], [2960, 3532]];
const STRIP_START = 8749;
const STRIP_SPEED = 6619 / 14;
const STRIP_WRAP = 3 * 2199;

/** Is `tick` in a chorus, with the strips on screen? */
export const inChorus = (tick: number): boolean => STRIP_RANGES.some(([a, b]) => tick >= a && tick <= b);

/** Moves the strips of the chorus at a steady speed (see `STRIP`). */
export function smoothStrips(tick: number, f: ModFrame) {
  const r = STRIP_RANGES.find(([a, b]) => tick >= a && tick <= b);
  if (!r) return;
  const tx = STRIP_START - Math.round(((tick - r[0]) * STRIP_SPEED) % STRIP_WRAP);
  f.edit({ char: STRIP }, (c) => { c.matrix = { ...c.matrix, tx }; });
}

/** A box [xmin, ymin, xmax, ymax] in the twips of a character. */
export type Area = readonly [number, number, number, number];

/** An English text in the place of Japanese glyphs. Sizes in px of the character (twips / 20). */
export interface Label {
  /** `\n` breaks a line. */
  en: string;
  /** The box of the Japanese glyphs. Default: the bounds of the character. */
  area?: Area;
  /** The box grows to at least this width and height (px): to the right of a left-aligned label, to the left of a
   *  right-aligned one, else about its centre. */
  w?: number;
  h?: number;
  /** The largest em (px). Default: 0.9 of the height of the box. */
  size?: number;
  color: Rgba;
  /** Default: center. */
  align?: Align;
  /** The outlines, inside out: each is a glow of this colour and width (px). */
  outline?: readonly (readonly [Rgba, number])[];
  /** Keep these baselines (twips) and this distance between them: one line of `en` on each, shrunk to the width. */
  keep?: { first: number; lead: number };
  /** Lettering in place of a text, centred in the box and shrunk to its width (or on the lines of `keep`). Its edges take the place of `outline`. */
  look?: Look;
}

/** The glyphs to remove from a shape: the contours inside `area` (with a fill of one of `colors`, 0xrrggbb, when
 *  given, and width at most `maxW` twips when given so outer label fills stay). */
export interface Cut {
  area: Area;
  colors?: readonly number[];
  maxW?: number;
}

/** The text of label `l` on a character with bounds `b`: shrunk (and, when that is not enough, wrapped) to fit the
 *  box and centred in it, or on the baselines of `l.keep`. With a look: the lettering, centred in the box. */
export function label(l: Label, b: Rect, font: Font): StaticText | Shape {
  const [xmin, ymin, xmax, ymax] = l.area ?? [b.xmin, b.ymin, b.xmax, b.ymax];
  const box = growBox({ xmin, ymin, xmax, ymax }, l.w, l.h, l.align);
  const size = l.size ?? ((box.ymax - box.ymin) / 20) * 0.9;
  if (l.look && l.keep) {
    const { font: own } = l.look;
    return restyle(layout(l.en, own, box, size, l.align ?? 'center', [l.color], l.keep).t, () => own, l.look);
  }
  if (l.look) {
    return lettering(l.en, {
      ...l.look, face: l.look.face ?? l.color, size, align: l.align ?? 'center',
      width: (box.xmax - box.xmin) / 20, x: (box.xmin + box.xmax) / 40, y: (box.ymin + box.ymax) / 40,
    });
  }
  return layout(l.en, font, box, size, l.align ?? 'center', [l.color], l.keep ?? null, 0.6, 0.95).t;
}

/** The glows that draw the outlines of label `l` (none for lettering). */
export function outlines(l: Label): Filter[] {
  return l.look ? [] : (l.outline ?? []).map(([color, px]) => glow(color, px * 1.5, 12));
}

/** Shape `s` without the contours that `cuts` name. */
export function strip(s: Shape, cuts: readonly Cut[]): Shape {
  const paths = s.paths.map((p) => {
    const fill = p.kind === 'fill' ? s.fills[p.style] : undefined;
    const rgb = fill?.type === 'solid' ? (fill.color[0] << 16) | (fill.color[1] << 8) | fill.color[2] : -1;
    const mine = cuts.filter((c) => !c.colors || c.colors.includes(rgb));
    if (p.kind !== 'fill' || !mine.length) return p;
    const kept = subpaths(p.path).filter((c) => {
      const b = pathBox(c);
      return !mine.some(({ area: [x0, y0, x1, y1], maxW }) => b.xmin >= x0 && b.ymin >= y0 && b.xmax <= x1 && b.ymax <= y1 && (maxW === undefined || b.xmax - b.xmin <= maxW));
    });
    return { ...p, path: kept.flat() };
  });
  return { ...s, paths: paths.filter((p) => p.path.length) };
}
