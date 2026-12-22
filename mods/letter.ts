// Lettering: words as a shape of glyph outlines, for logos and big words that the movies draw as art. A lettering
// has a face (a solid colour or a gradient) and edges under it: outlines of a given width, drop shadows and
// extrusions. Each letter can move, turn and scale, the whole can slant, turn and warp.
import type { FillStyle, Font, LineStyle, PathData, Rect, Rgba, Shape, StaticText, SwfDoc } from '../src/format/doc';
import { glyphOf } from '../src/mod';
import { mapPath, pathBox, subpaths, type Align } from './kit';

/** A solid colour, or a linear gradient over the box of the lettering: stops (0..1, colour) along `angle` degrees
 *  (90, the default: top to bottom). */
export type Paint = Rgba | { stops: readonly [number, Rgba][]; angle?: number };

/** An edge under the face: an outline `px` wide outside the face (0: the face only), moved by `dx`, `dy` px. With
 *  `steps`, the edge repeats at `steps` even steps from the face to the offset: an extrusion. */
export interface Edge { px: number; paint: Paint; dx?: number; dy?: number; steps?: number }

/** How one letter differs from the line: moved (px), turned (degrees) and scaled about its centre. */
export interface Nudge { dx?: number; dy?: number; turn?: number; scale?: number }

export interface LetterStyle {
  font: Font;
  /** The em in px. */
  size: number;
  face: Paint;
  /** The face of letter `i` (not counting spaces and line breaks), in place of `face`: words of another colour. */
  faceOf?: (i: number) => Paint;
  /** The face grows by this width (px) in its own paint: the thin strokes of a font as heavy as those of the movie. */
  bold?: number;
  /** The edges, the lowest first. */
  edges?: readonly Edge[];
  /** The distance of two baselines (px). Default: 1.1 em. */
  lead?: number;
  /** The em of each line as a part of `size` (default 1). */
  lineScale?: readonly number[];
  /** The centre of the lettering (px). Default: the origin. */
  x?: number;
  y?: number;
  /** (`x`, `y`) is the anchor of the first line on its baseline, not the centre of the lettering: lines of different
   *  letters stay on the same line. */
  baseline?: boolean;
  align?: Align;
  /** Space added after each letter (px). */
  tracking?: number;
  /** The width of a space as a part of the em, in place of the advance of the font: wide edges need wider spaces. */
  wordSpace?: number;
  /** The shrink to this width (px) when the widest line is wider. */
  width?: number;
  /** The x shift of a point per px above the baseline: an italic lean (> 0 leans right). */
  slant?: number;
  /** The turn of the whole (degrees, clockwise). */
  turn?: number;
  /** The change of each letter: `i` counts the letters that are not spaces, of `n`. */
  each?: (i: number, n: number, ch: string) => Nudge;
  /** A change of each point (px, about the centre of the lettering) after all other changes. */
  warp?: (x: number, y: number) => [number, number];
}

function grow(r: Rect, p: PathData, pad: number): void {
  for (let k = 0; k < p.length;) {
    const n = p[k] === 2 ? 2 : 1;
    for (let j = 0; j < n; j++) {
      const x = p[k + 1 + j * 2]!, y = p[k + 2 + j * 2]!;
      r.xmin = Math.min(r.xmin, x - pad); r.xmax = Math.max(r.xmax, x + pad);
      r.ymin = Math.min(r.ymin, y - pad); r.ymax = Math.max(r.ymax, y + pad);
    }
    k += 1 + n * 2;
  }
}

/** The fill of `paint` over box `b` (twips). */
function fillOf(paint: Paint, b: Rect): FillStyle {
  if (!('stops' in paint)) return { type: 'solid', color: paint };
  const a = ((paint.angle ?? 90) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const w = b.xmax - b.xmin, h = b.ymax - b.ymin;
  const s = (Math.abs(w * cos) + Math.abs(h * sin)) / 32768;
  return {
    type: 'linear', spread: 'pad', linearRgb: false,
    matrix: { a: cos * s, b: sin * s, c: -sin * s, d: cos * s, tx: (b.xmin + b.xmax) / 2, ty: (b.ymin + b.ymax) / 2 },
    stops: paint.stops.map(([r, color]) => ({ ratio: Math.round(r * 255), color })),
  };
}

/** A round stroke `width` twips wide in `paint`. A gradient stroke carries the gradient as its fill (LINESTYLE2). */
function lineOf(paint: Paint, width: number, b: Rect): LineStyle {
  return {
    width, color: 'stops' in paint ? paint.stops[0]![1] : paint,
    ...('stops' in paint ? { fill: fillOf(paint, b) } : {}),
    startCap: 'round', endCap: 'round', join: 'round', miter: 3,
    noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
  };
}

/** The contours of each letter of `str` (lines split at `\n`) in `style`, in px about the centre of the lettering. */
export function letterPaths(str: string, style: LetterStyle): PathData[] {
  const { font } = style;
  const advances = font.advances;
  if (!advances) throw new Error(`font ${font.name} has no advances`);
  const lines = str.split('\n');
  const track = style.tracking ?? 0;
  const advance = (ch: string, size: number) =>
    ch === ' ' && style.wordSpace !== undefined ? style.wordSpace * size : (advances[glyphOf(font, ch.codePointAt(0)!)]! * size) / font.em;
  const lineWidth = (line: string, size: number) => [...line].reduce((w, ch) => w + advance(ch, size) + track, -track);
  const scale = (row: number) => style.lineScale?.[row] ?? 1;
  const widest = Math.max(...lines.map((l, row) => lineWidth(l, style.size * scale(row))));
  // the em and the lead shrink to the width
  const k = style.width !== undefined && widest > style.width ? style.width / widest : 1;
  const lead = (style.lead ?? style.size * 1.1) * k;
  const n = [...str].filter((ch) => ch.trim() && ch !== '\n').length;
  const slant = style.slant ?? 0;
  const out: PathData[] = [];
  let i = 0, y = 0;
  lines.forEach((line, row) => {
    const size = style.size * scale(row) * k, s = size / font.em, cap = size * 0.7;
    if (row > 0) y += lead * scale(row);
    const w = lineWidth(line, size);
    let x = style.align === 'left' ? 0 : style.align === 'right' ? -w : -w / 2;
    for (const ch of line) {
      const g = glyphOf(font, ch.codePointAt(0)!);
      const adv = advance(ch, size);
      if (ch.trim()) {
        const nudge = style.each?.(i, n, ch) ?? {};
        const cx = x + adv / 2, cy = y - cap / 2;
        const t = ((nudge.turn ?? 0) * Math.PI) / 180, ks = nudge.scale ?? 1, ct = Math.cos(t) * ks, st = Math.sin(t) * ks;
        const x0 = x, dx = nudge.dx ?? 0, dy = nudge.dy ?? 0;
        out.push(mapPath(font.glyphs[g]!, (gx, gy) => {
          const px = x0 + gx * s - cx, py = y + gy * s - cy;
          const qx = cx + px * ct - py * st + dx, qy = cy + px * st + py * ct + dy;
          return [qx - slant * (qy - y), qy];
        }));
        i++;
      }
      x += adv + track;
    }
  });
  const b = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity };
  for (const p of out) grow(b, p, 0);
  const mx = style.baseline ? 0 : (b.xmin + b.xmax) / 2, my = style.baseline ? 0 : (b.ymin + b.ymax) / 2;
  const t = ((style.turn ?? 0) * Math.PI) / 180, ct = Math.cos(t), st = Math.sin(t);
  const ox = style.x ?? 0, oy = style.y ?? 0;
  return out.map((p) => mapPath(p, (x, y) => {
    const px = x - mx, py = y - my;
    const [qx, qy] = style.warp ? style.warp(px * ct - py * st, px * st + py * ct) : [px * ct - py * st, px * st + py * ct];
    return [qx + ox, qy + oy];
  }));
}

/** Twice the signed area of a closed contour (its curve controls as corners). */
function area(c: PathData): number {
  let a = 0, px = c[1]!, py = c[2]!;
  for (let k = 3; k < c.length;) {
    const n = c[k] === 2 ? 2 : 1;
    for (let j = 0; j < n; j++) {
      const x = c[k + 1 + j * 2]!, y = c[k + 2 + j * 2]!;
      a += px * y - x * py;
      px = x; py = y;
    }
    k += 1 + n * 2;
  }
  return a + px * c[2]! - c[1]! * py;
}

/** The islands of a glyph: each outer contour with the holes in it. The renderers fill a path by the even-odd rule, but
 *  a font fills its glyphs by the nonzero rule: strokes of hand-drawn fonts overlap, and their overlaps must not be
 *  holes. An outer contour turns as the largest contour does, a hole turns the other way. Each island is a path of its
 *  own, so overlapping islands add up. */
function islands(p: PathData): PathData[] {
  const contours = subpaths(p).map((c) => ({ c, a: area(c), b: pathBox(c) }));
  if (contours.length < 2) return [p];
  const sign = Math.sign(contours.reduce((m, x) => (Math.abs(x.a) > Math.abs(m.a) ? x : m)).a);
  const outer = contours.filter((x) => Math.sign(x.a) === sign);
  const holes = new Map<PathData, PathData[]>(outer.map((o) => [o.c, []]));
  // a contour that turns the other way outside every outer contour is filled too (its winding is -1)
  const lone: PathData[] = [];
  for (const h of contours) {
    if (Math.sign(h.a) === sign) continue;
    const cx = (h.b.xmin + h.b.xmax) / 2, cy = (h.b.ymin + h.b.ymax) / 2;
    // the smallest outer contour round the hole (囲 has a glyph part inside its hole: the part is not round it), or
    // round its centre where strokes make the hole together
    const smallest = (round: (o: Rect) => boolean) =>
      outer.reduce<(typeof outer)[number] | undefined>((m, o) => (round(o.b) && (!m || Math.abs(o.a) < Math.abs(m.a)) ? o : m), undefined);
    const best = smallest((o) => o.xmin <= h.b.xmin && o.xmax >= h.b.xmax && o.ymin <= h.b.ymin && o.ymax >= h.b.ymax)
      ?? smallest((o) => o.xmin <= cx && o.xmax >= cx && o.ymin <= cy && o.ymax >= cy);
    if (best) holes.get(best.c)!.push(h.c);
    else lone.push(h.c);
  }
  return [...outer.map((o) => [...o.c, ...holes.get(o.c)!.flat()]), ...lone];
}

/** A shape of the lettering of `str` in `style`, centred on the origin (twips). Each letter is a fill path of its
 *  own, so letters that overlap do not cut holes in each other. */
export function lettering(str: string, style: LetterStyle): Shape {
  const letters = twips(letterPaths(str, style));
  return build(letters, style, boxOf(letters), 0);
}

/** One shape of `shapes`, drawn in their order. */
export function joinShapes(shapes: readonly Shape[]): Shape {
  const out: Shape = { kind: 'shape', id: 0, bounds: { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity }, fills: [], lines: [], paths: [] };
  for (const s of shapes) {
    const f = out.fills.length, l = out.lines.length;
    out.fills.push(...s.fills);
    out.lines.push(...s.lines);
    for (const p of s.paths) out.paths.push({ ...p, style: p.style + (p.kind === 'fill' ? f : l) });
    out.bounds = {
      xmin: Math.min(out.bounds.xmin, s.bounds.xmin), ymin: Math.min(out.bounds.ymin, s.bounds.ymin),
      xmax: Math.max(out.bounds.xmax, s.bounds.xmax), ymax: Math.max(out.bounds.ymax, s.bounds.ymax),
    };
  }
  return out;
}

/** A shape for each letter of the lettering of `str` (not the spaces), each at its place in the lettering: for words
 *  that build up letter by letter. The gradients span the whole lettering. */
export function letterShapes(str: string, style: LetterStyle): Shape[] {
  const letters = twips(letterPaths(str, style));
  const face = boxOf(letters);
  return letters.map((p, i) => build([p], style, face, i));
}

/** What a text of the document becomes as lettering. `face`: default the colour of each run. */
export type Restyle = Pick<LetterStyle, 'bold' | 'edges'> & { face?: Paint };

/** The static text `t` as a shape of its glyph outlines in `style`: the letters keep their places, sizes and colours, and
 *  get the weight and the edges of the style. `fonts`: the font of a run by its id. */
export function restyle(t: StaticText, fonts: (id: number) => Font, style: Restyle): Shape {
  const m = t.matrix, letters: PathData[] = [], colors: Rgba[] = [];
  for (const r of t.runs) {
    const font = fonts(r.font), s = r.height / font.em;
    let x = r.x;
    for (const [g, adv] of r.glyphs) {
      const x0 = x, glyph = font.glyphs[g];
      if (glyph?.length) {
        letters.push(mapPath(glyph, (gx, gy) => {
          const px = x0 + gx * s, py = r.y + gy * s;
          return [Math.round(m.a * px + m.c * py + m.tx), Math.round(m.b * px + m.d * py + m.ty)];
        }));
        colors.push(r.color);
      }
      x += adv;
    }
  }
  const { face } = style;
  return build(letters, { bold: style.bold, edges: style.edges, face: face ?? colors[0]!, ...(face ? {} : { faceOf: (i: number) => colors[i]! }) }, boxOf(letters), 0);
}

/** The font of a run of a text of `doc`, for `restyle`. */
export function fontsOf(doc: SwfDoc): (id: number) => Font {
  return (id) => {
    const c = doc.characters[id];
    if (c?.kind !== 'font') throw new Error(`character ${id} is not a font`);
    return c;
  };
}

function twips(letters: readonly PathData[]): PathData[] {
  return letters.map((p) => mapPath(p, (x, y) => [Math.round(x * 20), Math.round(y * 20)]));
}

function boxOf(letters: readonly PathData[]): Rect {
  const r = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity };
  for (const p of letters) grow(r, p, 0);
  return r;
}

/** The shape of `letters` (twips) in `style`: the edges, then the face. `face`: the box of the gradients. `first`: the
 *  index of the first letter in the lettering. */
function build(letters: readonly PathData[], style: Pick<LetterStyle, 'face' | 'faceOf' | 'edges' | 'bold'>, face: Rect, first: number): Shape {
  const shape: Shape = { kind: 'shape', id: 0, bounds: boxOf(letters), fills: [], lines: [], paths: [] };
  for (const e of style.edges ?? []) {
    const steps = e.steps ?? 1;
    for (let k = steps; k >= 1; k--) {
      const ox = Math.round(((e.dx ?? 0) * 20 * k) / steps), oy = Math.round(((e.dy ?? 0) * 20 * k) / steps);
      const box = { xmin: face.xmin + ox, xmax: face.xmax + ox, ymin: face.ymin + oy, ymax: face.ymax + oy };
      const moved = letters.map((p) => mapPath(p, (x, y) => [x + ox, y + oy]));
      shape.fills.push(fillOf(e.paint, box));
      const fill = shape.fills.length - 1;
      if (e.px > 0) {
        shape.lines.push(lineOf(e.paint, Math.round(e.px * 40), box));
        const line = shape.lines.length - 1;
        for (const p of moved) shape.paths.push({ kind: 'line', style: line, path: p });
      }
      for (const p of moved) {
        for (const i of islands(p)) shape.paths.push({ kind: 'fill', style: fill, path: i });
        grow(shape.bounds, p, e.px * 20);
      }
    }
  }
  const faces = new Map<Paint, number>(), lines = new Map<number, number>();
  letters.forEach((p, k) => {
    const paint = style.faceOf?.(first + k) ?? style.face;
    let fill = faces.get(paint);
    if (fill === undefined) {
      shape.fills.push(fillOf(paint, face));
      faces.set(paint, (fill = shape.fills.length - 1));
      if (style.bold) {
        shape.lines.push(lineOf(paint, Math.round(style.bold * 40), face));
        lines.set(fill, shape.lines.length - 1);
      }
    }
    const line = lines.get(fill);
    if (line !== undefined) {
      shape.paths.push({ kind: 'line', style: line, path: p });
      grow(shape.bounds, p, style.bold! * 20);
    }
    for (const i of islands(p)) shape.paths.push({ kind: 'fill', style: fill, path: i });
  });
  return shape;
}
