// Helpers of the mods: English texts that fit the box of a Japanese text, texts of parts with their own size and
// colour, outlines, and new shapes from parts of the shapes of a movie.
import type { Filter, Font, Matrix, PathData, Rect, Rgba, Shape, StaticText, SwfDoc } from '../src/format/doc';
import { union } from '../src/geom';
import { object, text, textWidth, type Define, type ModFrame } from '../src/mod';
import type { Instance } from '../src/play';

export type Align = 'left' | 'center' | 'right';

/** The box of nothing: any box grows it to itself. */
const EMPTY: Rect = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity };

/** The static text `id` of `doc`. `who`: the mod, for the error. */
export function textOf(doc: SwfDoc, id: number, who: string): StaticText {
  const c = doc.characters[id];
  if (c?.kind !== 'text') throw new Error(`${who}: character ${id} is not a static text`);
  return c;
}

/** The shape `id` of `doc`. `who`: the mod, for the error. */
export function shapeOf(doc: SwfDoc, id: number, who: string): Shape {
  const c = doc.characters[id];
  if (c?.kind !== 'shape') throw new Error(`${who}: character ${id} is not a shape`);
  return c;
}

/** The font `id` of `doc`, with advances (a font of the movie with a layout can set English texts). `who`: the mod,
 *  for the error. */
export function fontOf(doc: SwfDoc, id: number, who: string): Font {
  const c = doc.characters[id];
  if (c?.kind !== 'font' || !c.advances) throw new Error(`${who}: character ${id} is not a font with a layout`);
  return c;
}

/** A child of a sprite that a mod makes in place of a shape (the edit sets `children` and an empty sprite). */
export function kid(char: number, depth: number, more: Partial<Instance> = {}): Instance {
  return { ...object({ char, depth }), ...more };
}

/** The children of such a sprite by depth. */
export function children(kids: readonly Instance[]): Map<number, Instance> {
  return new Map(kids.map((k) => [k.depth, k]));
}

/** An edit that puts sprites in place of shapes: each object of a shape that `composed` has (by shape id) becomes an
 *  empty sprite with those children, and gets the filters that `filters` has for that shape. Make it in `load`, call
 *  it on each tick. */
export function composer(
  define: Define, composed: ReadonlyMap<number, Map<number, Instance>>, filters?: ReadonlyMap<number, Filter[]>,
): (f: ModFrame) => void {
  const sprite = define({ kind: 'sprite', id: 0, timeline: { frames: [{ ops: [] }] } }).id;
  const shapes = new Set(composed.keys());
  return (f) => f.edit({ char: shapes }, (c) => {
    // a map of its own: a later edit of this tick (a mod that adds a child) changes the object in place
    c.children = new Map(composed.get(c.char)!);
    const more = filters?.get(c.char);
    if (more) c.filters = [...(c.filters ?? []), ...more];
    c.char = sprite;
  });
}

/** An outer glow: an outline of `color`, `blur` px wide. */
export function glow(color: Rgba, blur: number, strength: number): Filter {
  return { type: 'glow', color, blurX: blur, blurY: blur, strength, inner: false, knockout: false, passes: 1 };
}

/** The lines of a Japanese text: baseline (twips, in the space of the object), colour and em (twips), top down. */
export function linesOf(t: StaticText): { y: number; color: Rgba; height: number }[] {
  const by = new Map<number, { y: number; color: Rgba; height: number }>();
  for (const r of t.runs) {
    const y = t.matrix.ty + r.y * t.matrix.d;
    const l = by.get(y);
    if (!l) by.set(y, { y, color: r.color, height: r.height * t.matrix.d });
    else l.height = Math.max(l.height, r.height * t.matrix.d);
  }
  return [...by.values()].sort((a, b) => a.y - b.y);
}

/** Glyph units of the font: the top of a capital and the bottom of a descender, as parts of an em. */
export function metrics(font: Font): { cap: number; desc: number } {
  const extent = (code: number, pick: (y: number, m: number) => number) => {
    const d = font.glyphs[font.codes.indexOf(code)] ?? [];
    let m = 0;
    for (let k = 0; k < d.length;) {
      const n = d[k] === 2 ? 2 : 1;
      for (let j = 0; j < n; j++) m = pick(d[k + 2 + j * 2]!, m);
      k += 1 + n * 2;
    }
    return m / font.em;
  };
  return { cap: -extent(0x48, Math.min), desc: extent(0x67, Math.max) };
}

/** `en` broken into lines no wider than `width` px at em `size` (a word wider than that has a line of its own), with
 *  the paragraph (the part between two `\n`) of each line. */
function wrap(en: string, font: Font, size: number, width: number): { line: string; para: number }[] {
  const out: { line: string; para: number }[] = [];
  en.split('\n').forEach((part, para) => {
    let line = '';
    for (const word of part.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, font, size) > width) {
        out.push({ line, para });
        line = word;
      } else line = next;
    }
    out.push({ line, para });
  });
  return out;
}

/** An English text in `area` (twips): with `keep`, on the baselines `keep.first` + i `keep.lead` and shrunk to the
 *  width; else shrunk down to `least` of the size (and, when that is not enough, wrapped) to fit the box, centred in
 *  it. Each try shrinks the em by `step`. `colors`: a colour for each paragraph of `en`. Returns the text and its
 *  lines. */
export function layout(
  en: string, font: Font, area: Rect, size: number, align: Align, colors: readonly Rgba[], keep: { first: number; lead: number } | null,
  least = 0.6, step = 0.94,
): { t: StaticText; lines: string[] } {
  const { cap, desc } = metrics(font);
  const w = (area.xmax - area.xmin) / 20, h = (area.ymax - area.ymin) / 20;
  const x = align === 'left' ? area.xmin / 20 : align === 'right' ? area.xmax / 20 : (area.xmin + area.xmax) / 40;
  if (keep) {
    const lines = en.split('\n');
    const widest = Math.max(...lines.map((l) => textWidth(l, font, size)));
    const s = widest > w ? (size * w) / widest : size;
    return { t: text(en, font, x, keep.first / 20, { size: s, color: colors[0]!, colors, align, leading: keep.lead / 20 }), lines };
  }
  const height = (n: number, em: number) => (n - 1) * em * 1.15 + (cap + desc) * em;
  const fits = (ls: { line: string }[], em: number) => height(ls.length, em) <= h && ls.every((l) => textWidth(l.line, font, em) <= w);
  // first the lines of `en` down to `least` of the size, then wrapped lines down to 0.3
  let s = size, lines = wrap(en, font, s, Infinity);
  while (s > size * least && !fits(lines, s)) s *= step;
  if (!fits(lines, s)) {
    s = size;
    lines = wrap(en, font, s, w);
    while (s > size * 0.3 && !fits(lines, s)) {
      s *= step;
      lines = wrap(en, font, s, w);
    }
  }
  const top = (area.ymin + area.ymax) / 40 - height(lines.length, s) / 2;
  const strs = lines.map((l) => l.line);
  const lineColors = lines.map((l) => colors[Math.min(l.para, colors.length - 1)]!);
  return { t: text(strs.join('\n'), font, x, top + cap * s, { size: s, color: lineColors[0]!, colors: lineColors, align, leading: s * 1.15 }), lines: strs };
}

/** Box `b` (twips) grown to at least `w` x `h` px: across to the right of a left-aligned text, to the left of a
 *  right-aligned one, else about its centre; down about its centre. */
export function growBox(b: Rect, w = 0, h = 0, align: Align = 'center'): Rect {
  const width = Math.max(b.xmax - b.xmin, w * 20), hh = Math.max(b.ymax - b.ymin, h * 20) / 2, cy = (b.ymin + b.ymax) / 2;
  const xmin = align === 'left' ? b.xmin : align === 'right' ? b.xmax - width : (b.xmin + b.xmax - width) / 2;
  return { xmin, xmax: xmin + width, ymin: cy - hh, ymax: cy + hh };
}

/** The English text `en` in `area` (twips) in place of a Japanese text with the lines `lines` (`linesOf`) and the
 *  matrix `m`: at the em of its largest line (or `size`), in the colours of its lines (or `colors`). When `en` has as
 *  many lines as the Japanese text, the text is upright and `wrap` is off, the English lines keep the Japanese
 *  baselines. Else the English text fits the box (`layout`). */
export function inPlace(
  en: string, font: Font, area: Rect, lines: readonly { y: number; color: Rgba; height: number }[], m: Matrix,
  opts: { size?: number; align?: Align; colors?: readonly Rgba[]; wrap?: boolean } = {},
): StaticText {
  const size = opts.size ?? Math.max(...lines.map((l) => l.height)) / 20;
  const n = en.split('\n').length;
  const keep = !opts.wrap && n === lines.length && m.b === 0 && m.c === 0
    ? { first: lines[0]!.y, lead: n > 1 ? (lines[n - 1]!.y - lines[0]!.y) / (n - 1) : 0 }
    : null;
  return layout(en, font, area, size, opts.align ?? 'center', opts.colors ?? lines.map((l) => l.color), keep).t;
}

/** The text `t` with only its first `n` glyphs that are not spaces (and the spaces between them). */
export function prefix(t: StaticText, lines: readonly string[], n: number): StaticText {
  let left = n;
  const runs = t.runs.map((r, i) => {
    const line = [...lines[i]!];
    let k = 0;
    while (k < line.length && left > 0) {
      if (line[k] !== ' ') left--;
      k++;
    }
    return { ...r, glyphs: r.glyphs.slice(0, k) };
  });
  return { ...t, runs };
}

/** The texts of a line that shows glyph by glyph in `total` steps: step k (from 0) shows the share (k + 1) / total
 *  of the letters of `t` (`lines`: its lines, as `layout` gives them). */
export function revealSteps(t: StaticText, lines: readonly string[], total: number): StaticText[] {
  const letters = lines.join('').replaceAll(' ', '').length;
  return Array.from({ length: total }, (_, k) => prefix(t, lines, Math.ceil(((k + 1) / total) * letters)));
}

/** Shows the English text of a line that shows glyph by glyph: in the object at the depths `under`, it counts the
 *  visible glyph objects (characters `members`), removes the objects of `drop` (the glyphs and the marks over them)
 *  and adds `steps[n - 1]` for n glyphs (the last step for more). With `carry` the step takes the colour transform and
 *  the filters of the first glyph object (a line that fades or glows). Without a glyph object it does nothing. */
export function reveal(
  f: ModFrame, under: readonly number[], members: ReadonlySet<number>, drop: ReadonlySet<number>, steps: readonly Instance[], carry: boolean,
): void {
  const at = f.at(under);
  if (!at) return;
  let n = 0;
  let first: Instance | undefined;
  for (const c of at.children.values()) {
    if (!c.visible || !members.has(c.char)) continue;
    n++;
    first ??= c;
  }
  if (!first) return;
  f.remove({ under, char: drop });
  const step = steps[Math.min(n, steps.length) - 1]!;
  f.add(carry && (first.cx || first.filters) ? { ...step, cx: first.cx, filters: first.filters } : step, under);
}

/** One text with the runs of all `parts`. */
export function merge(parts: readonly StaticText[]): StaticText {
  const bounds = parts.reduce<Rect | null>((b, p) => (p.bounds.xmin < p.bounds.xmax ? union(b, p.bounds) : b), null);
  return { ...parts[0]!, bounds: bounds ?? { ...EMPTY }, runs: parts.flatMap((p) => p.runs) };
}

/** A piece of a line: its em (px), colour and baseline shift (px, down). */
export interface Piece { s: string; size: number; color: Rgba; dy?: number }

/** A line of pieces on the baseline `y`, placed at `x` by `align` (stage px), shrunk to `width` px when wider. */
export function row(pieces: readonly Piece[], font: Font, x: number, y: number, align: Align, width = Infinity): StaticText {
  const full = pieces.reduce((s, p) => s + textWidth(p.s, font, p.size), 0);
  const k = Math.min(1, width / full), w = full * k;
  let cx = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  return merge(pieces.map((p) => {
    const t = text(p.s, font, cx, y + (p.dy ?? 0) * k, { size: p.size * k, color: p.color });
    cx += textWidth(p.s, font, p.size * k);
    return t;
  }));
}

/** The closed contours of a path, each from its move. */
export function subpaths(p: PathData): PathData[] {
  const out: PathData[] = [];
  for (let k = 0; k < p.length;) {
    const n = p[k] === 2 ? 5 : 3;
    if (p[k] === 0 || !out.length) out.push([]);
    out[out.length - 1]!.push(...p.slice(k, k + n));
    k += n;
  }
  return out;
}

/** The box of a path (with the curve controls). */
export function pathBox(p: PathData): Rect {
  const r = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity };
  for (let k = 0; k < p.length;) {
    const n = p[k] === 2 ? 2 : 1;
    for (let j = 0; j < n; j++) {
      const x = p[k + 1 + j * 2]!, y = p[k + 2 + j * 2]!;
      r.xmin = Math.min(r.xmin, x); r.xmax = Math.max(r.xmax, x); r.ymin = Math.min(r.ymin, y); r.ymax = Math.max(r.ymax, y);
    }
    k += 1 + n * 2;
  }
  return r;
}

/** A change of one point of a path (twips). */
export type Move = (x: number, y: number) => readonly [number, number];

/** Path `p` with each point and curve control changed by `f`. */
export function mapPath(p: PathData, f: Move): PathData {
  const out = [...p];
  for (let k = 0; k < out.length;) {
    const n = out[k] === 2 ? 2 : 1;
    for (let j = 0; j < n; j++) {
      const i = k + 1 + j * 2;
      const [x, y] = f(out[i]!, out[i + 1]!);
      out[i] = x;
      out[i + 1] = y;
    }
    k += 1 + n * 2;
  }
  return out;
}

/** Shape `s` with the points of the paths that `pick` accepts (all paths without it) changed by `f` and rounded to
 *  whole twips. Its box grows with the paths. */
export function mapShape(s: Shape, f: Move, pick?: (k: number) => boolean): Shape {
  const paths = s.paths.map((p, k) => (pick && !pick(k) ? p : {
    ...p,
    path: mapPath(p.path, (x, y) => {
      const [a, b] = f(x, y);
      return [Math.round(a), Math.round(b)];
    }),
  }));
  const bounds = paths.reduce((b, p) => union(b, pathBox(p.path)) ?? b, s.bounds);
  return { ...s, paths, bounds };
}

/** Shape `s` with only the contours that `keep` accepts (`k`: the index of the path in `s.paths`). */
export function subset(s: Shape, keep: (k: number, box: Rect) => boolean): Shape {
  let bounds: Rect | null = null;
  const paths = s.paths.flatMap((dp, k) => {
    const kept = subpaths(dp.path).filter((c) => {
      const b = pathBox(c);
      if (!keep(k, b)) return false;
      bounds = union(bounds, b);
      return true;
    });
    return kept.length ? [{ ...dp, path: kept.flat() }] : [];
  });
  return { ...s, bounds: bounds ?? { ...EMPTY }, paths };
}

/** A shape of one solid fill with the contours `paths`. */
export function solid(paths: readonly PathData[], color: Rgba): Shape {
  const bounds = paths.reduce<Rect | null>((b, p) => union(b, pathBox(p)), null) ?? { ...EMPTY };
  return { kind: 'shape', id: 0, bounds, fills: [{ type: 'solid', color }], lines: [], paths: [{ kind: 'fill', style: 0, path: paths.flat() }] };
}

/** A circle of radius `r` around (`cx`, `cy`) (twips): `n` quadratic curves. With 8 of them it is up to 0.3 % too large
 *  between their ends, with 32 it is exact to a twip. */
export function circle(cx: number, cy: number, r: number, n = 8): PathData {
  const out: PathData = [0, Math.round(cx + r), Math.round(cy)];
  const k = r / Math.cos(Math.PI / n);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) * 2 * Math.PI) / n, b = ((i + 1) * 2 * Math.PI) / n;
    out.push(2, Math.round(cx + k * Math.cos(a)), Math.round(cy + k * Math.sin(a)), Math.round(cx + r * Math.cos(b)), Math.round(cy + r * Math.sin(b)));
  }
  return out;
}

/** A path from drawing commands in px: `M x y`, `L x y`, `Q cx cy x y`, `Z` (back to the start of the contour). */
export function draw(d: string): PathData {
  const out: PathData = [];
  let start: readonly [number, number] = [0, 0];
  for (const [, op, args] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const n = args!.trim().split(/[\s,]+/).filter(Boolean).map((v) => Math.round(Number(v) * 20));
    if (n.some(Number.isNaN) || n.length !== { M: 2, L: 2, Q: 4, Z: 0 }[op as 'M']) throw new Error(`draw: bad drawing command ${op}${args}`);
    if (op === 'M') start = [n[0]!, n[1]!];
    out.push(...(op === 'Z' ? [1, ...start] : [op === 'M' ? 0 : op === 'L' ? 1 : 2, ...n]));
  }
  return out;
}

/** A rectangle contour (twips). */
export function rect(r: Rect): PathData {
  return [0, r.xmin, r.ymin, 1, r.xmax, r.ymin, 1, r.xmax, r.ymax, 1, r.xmin, r.ymax, 1, r.xmin, r.ymin];
}

/** Shape `s` with its contours that span `part` of its width or more scaled sideways by `k` about x `cx` (twips):
 *  bands and strips grow, what sits on them keeps its form. A set in place of `part` names the paths (indices in
 *  `s.paths`) whose contours all scale: use it for a band with holes for parts that are paths of their own (the panels of
 *  a ceiling), because a hole and its part must move together. */
export function widen(s: Shape, cx: number, k: number, part: number | ReadonlySet<number> = 0.9): Shape {
  const full = s.bounds.xmax - s.bounds.xmin;
  const paths = s.paths.map((dp, n) => ({
    ...dp,
    path: subpaths(dp.path).flatMap((c) => {
      const b = pathBox(c);
      if (typeof part === 'number' ? b.xmax - b.xmin < full * part : !part.has(n)) return c;
      return mapPath(c, (x, y) => [Math.round(cx + (x - cx) * k), y]);
    }),
  }));
  const grown = { xmin: Math.min(s.bounds.xmin, Math.round(cx + (s.bounds.xmin - cx) * k)), xmax: Math.max(s.bounds.xmax, Math.round(cx + (s.bounds.xmax - cx) * k)) };
  return { ...s, bounds: { ...s.bounds, ...grown }, paths };
}
