// Tools of the English mod of Ultimate Yakiniku Restaurant. The movie is all shapes: its labels are contours in flat
// colours that do not overlap (a letter leaves a hole of its form in the edge under it, the edge a hole in the paper).
// So `erase` removes all small contours of a box in every colour: the holes go with the letters, and the paper is
// whole again. English letters then go over it.
import type { PathData, Rect, Rgba, Shape } from '../../src/format/doc';
import { union } from '../../src/geom';
import { mapPath, pathBox, solid, subpaths } from '../kit';
import { joinShapes, lettering, type Edge, type LetterStyle } from '../letter';

/** A box [xmin, ymin, xmax, ymax] in px of a shape. */
export type Box4 = readonly [number, number, number, number];

const inside = (b: Rect, [x0, y0, x1, y1]: Box4) => b.xmin >= x0 * 20 && b.ymin >= y0 * 20 && b.xmax <= x1 * 20 && b.ymax <= y1 * 20;
const rgb = (s: Shape, k: number): number => {
  const p = s.paths[k]!, f = p.kind === 'fill' ? s.fills[p.style] : undefined;
  return f?.type === 'solid' ? (f.color[0] << 16) | (f.color[1] << 8) | f.color[2] : -1;
};

/** Shape `s` without the contours inside `area` (px). `max`: only contours at most this wide and high (px).
 *  `colors`: only fills of these colours (0xrrggbb). */
export function erase(s: Shape, area: Box4, max = Infinity, colors?: readonly number[]): Shape {
  const paths = s.paths.map((p, k) => {
    if (p.kind !== 'fill' || (colors && !colors.includes(rgb(s, k)))) return p;
    return { ...p, path: subpaths(p.path).filter((c) => {
      const b = pathBox(c);
      return !inside(b, area) || b.xmax - b.xmin > max * 20 || b.ymax - b.ymin > max * 20;
    }).flat() };
  });
  return { ...s, paths: paths.filter((p) => p.path.length) };
}

/** `art` over the paths of `s` up to index `at` (default: all of them), under the paths after it. */
export function over(s: Shape, art: readonly Shape[], at = s.paths.length): Shape {
  const top = joinShapes(art), f = s.fills.length, l = s.lines.length;
  return {
    ...s, bounds: union(s.bounds, top.bounds)!, fills: [...s.fills, ...top.fills], lines: [...s.lines, ...top.lines],
    paths: [...s.paths.slice(0, at), ...top.paths.map((p) => ({ ...p, style: p.style + (p.kind === 'fill' ? f : l) })), ...s.paths.slice(at)],
  };
}

/** A patch of one colour with the corners `points` (px), for `over`: it fills what shows through the holes of a paper. */
export function patch(points: readonly (readonly [number, number])[], color: Rgba): Shape {
  return solid([[...points, points[0]!].flatMap(([x, y], i) => [i ? 1 : 0, Math.round(x * 20), Math.round(y * 20)])], color);
}
/** The corners of a box, for `patch`. */
export const corners = ([x0, y0, x1, y1]: Box4) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const;

/** The line `en` with its left end at `x` and its baseline at `y` (px), at most `width` px wide. */
export function line(en: string, x: number, y: number, width: number, style: LetterStyle): Shape {
  return lettering(en, { ...style, align: 'left', baseline: true, x, y, width });
}

/** The contour `path` as a round line `width` twips wide. */
function stroke(path: PathData, color: Rgba, width: number): Shape {
  const b = pathBox(path), pad = Math.ceil(width / 2);
  return {
    kind: 'shape', id: 0, fills: [], paths: [{ kind: 'line', style: 0, path }],
    bounds: { xmin: b.xmin - pad, ymin: b.ymin - pad, xmax: b.xmax + pad, ymax: b.ymax + pad },
    lines: [{ width: Math.round(width), color, startCap: 'round', endCap: 'round', join: 'round', miter: 3, noHScale: false, noVScale: false, pixelHinting: false, noClose: false }],
  };
}

/** The contour `path` in `color` with the edges of a lettering. */
export function outlined(path: PathData, color: Rgba, edges: readonly Edge[]): Shape {
  return joinShapes([...edges.map((e) => stroke(path, e.paint as Rgba, e.px * 40)), solid([path], color)]);
}

/** The corners of a label that is not a box: left top, right top, left bottom, right bottom, as parts of a box. */
type Quad = readonly (readonly [number, number])[];
const UPRIGHT: Quad = [[0, 0], [1, 0], [0, 1], [1, 1]];

/** The seal "お燐の地獄亭" of the restaurant (on the aprons, the curtain and the framed sign): its ring, its brush blot and
 *  its caption "Orin's jigokutei" stay, the glyphs in the ring become "Orin's HELL DINER". The seal is the largest
 *  contour of fill `red` inside `area` with an edge of fill `halo`, on fill `paper`. */
export function seal(s: Shape, red: number, halo: number, paper: Rgba, letters: Omit<LetterStyle, 'size' | 'face'>, quad: Quad = UPRIGHT, area: Box4 = [-1e6, -1e6, 1e6, 1e6]): Shape {
  const pick = (color: number) => {
    const k = s.paths.findIndex((_, i) => rgb(s, i) === color && subpaths(s.paths[i]!.path).some((c) => { const b = pathBox(c); return inside(b, area) && b.xmax - b.xmin > 300; }));
    if (k < 0) throw new Error(`seal: no fill ${color.toString(16)}`);
    const all = subpaths(s.paths[k]!.path), mine = all.filter((c) => inside(pathBox(c), area));
    const size = (c: number[]) => { const b = pathBox(c); return (b.xmax - b.xmin) * (b.ymax - b.ymin); };
    return { k, rest: all.filter((c) => !mine.includes(c)), mine, big: mine.reduce((m, c) => (size(c) > size(m) ? c : m)) };
  };
  const r = pick(red), h = pick(halo), ring = pathBox(r.big);
  // the caption and the hairs of the brush are outside the box of the glyphs
  const inset = 1.2;
  const glyphs: Box4 = [ring.xmin / 20 + inset, ring.ymin / 20 + inset, ring.xmax / 20 - inset / 2, ring.ymax / 20 - inset / 2];
  const kept = r.mine.filter((c) => c === r.big || !inside(pathBox(c), glyphs));
  const outer = outermost(h.mine.filter((c) => pathBox(c).ymin < ring.ymax)), caption = h.mine.filter((c) => pathBox(c).ymin >= ring.ymax);
  const w = ring.xmax - ring.xmin, hh = ring.ymax - ring.ymin;
  // a point of the unit box of the seal in twips of the shape
  const at = (u: number, v: number): [number, number] => {
    const [a, b, c, d] = quad as readonly [Quad[0], Quad[0], Quad[0], Quad[0]];
    const f = (i: 0 | 1) => (a[i]! * (1 - u) + b[i]! * u) * (1 - v) + (c[i]! * (1 - u) + d[i]! * u) * v;
    return [ring.xmin + f(0) * w, ring.ymin + f(1) * hh];
  };
  const fill = (s.fills[(s.paths[h.k]!).style] as { color: Rgba }).color;
  const ink = (s.fills[(s.paths[r.k]!).style] as { color: Rgba }).color;
  // the paper in the ring, with round corners and room for the blot of the brush at the top right. It also covers the
  // strokes of the glyphs that touch the ring
  const round = (ru: number, rv: number, blot: boolean): PathData => {
    const out: PathData = [];
    for (let i = 0; i <= 72; i++) {
      const a = ((i % 72) / 72) * 2 * Math.PI, e = 0.34, cos = Math.cos(a), sin = Math.sin(a);
      let u = 0.5 + ru * Math.sign(cos) * Math.abs(cos) ** e, v = 0.5 + rv * Math.sign(sin) * Math.abs(sin) ** e;
      const du = (u - 0.86) / 0.21, dv = (v - 0.04) / 0.24, far = Math.hypot(du, dv);
      if (blot && far < 1) { u = 0.86 + (du / far) * 0.21; v = 0.04 + (dv / far) * 0.24; }
      const [x, y] = at(u, v);
      out.push(i ? 1 : 0, Math.round(x), Math.round(y));
    }
    return out;
  };
  const panel = round(0.425, 0.41, true);
  // the words in the unit box: rows [text, centre x, centre y, width, height of the capitals]
  const rows: readonly (readonly [string, number, number, number, number])[] = [["Orin's", 0.33, 0.21, 0.42, 0.17], ['HELL', 0.5, 0.45, 0.72, 0.21], ['DINER', 0.5, 0.75, 0.8, 0.21]];
  const words = rows.map(([en, cx, cy, wide, high]) => {
    const size = 100, plain = lettering(en, { ...letters, bold: undefined, edges: undefined, face: ink, size });
    const pw = (plain.bounds.xmax - plain.bounds.xmin) / 20, ph = (plain.bounds.ymax - plain.bounds.ymin) / 20;
    const kx = wide / pw, ky = high / ph;
    return lettering(en, { ...letters, face: ink, size, warp: (x, y) => { const [X, Y] = at(cx + x * kx, cy + y * ky); return [X / 20, Y / 20]; } });
  });
  // over the last path that has a part of the seal: the paper between the glyphs can come after them
  const seen = (paper[0] << 16) | (paper[1] << 8) | paper[2];
  const top = s.paths.reduce((m, p, i) => (rgb(s, i) === seen && subpaths(p.path).some((c) => inside(pathBox(c), glyphs)) ? Math.max(m, i) : m), Math.max(r.k, h.k));
  const paths = s.paths.map((p, k) => (k === r.k ? { ...p, path: r.rest.flat() } : k === h.k ? { ...p, path: h.rest.flat() } : p));
  return over({ ...s, paths }, [...outer.map((c) => solid([c], fill)), ...(caption.length ? [solid(caption, fill)] : []), solid([round(0.48, 0.48, false)], fill), stroke(r.big, fill, w * 0.05), solid(kept, ink), stroke(panel, fill, w * 0.075), solid([panel], paper), ...words], top + 1);
}

/** A bottle: the index of the path with the white edges of its three columns of glyphs, about how far it is turned
 *  (degrees clockwise), and the box of its label (px) when the path has other art. */
export type Bottle = readonly [path: number, turn: number, area?: Box4];
/** The columns of a label, left to right. */
const COLUMNS = ['HYPER BOCK', "KILL 'EM ALL", 'OOEYAMA'];
const PAPER: Rgba = [227, 226, 216, 255];

/** The bottles of shape `s` with English labels: paper goes over the glyphs in the outline of their white edge, and the
 *  English columns stand in their places, turned as the glyphs. */
export function bottles(s: Shape, all: readonly Bottle[], letters: Omit<LetterStyle, 'size'>): Shape {
  let out = s;
  // from the last path to the first: the indices before a change stay
  for (const [k, about, area] of [...all].sort((a, b) => b[0] - a[0])) {
    const edges = outermost(subpaths(s.paths[k]!.path));
    const columns = edges.filter((c) => { const b = pathBox(c); return b.ymax - b.ymin + b.xmax - b.xmin > 200 && (!area || inside(b, area)); });
    const t = turnOf(columns, about), cos = Math.cos(t), sin = Math.sin(t);
    // a hand on the label cuts a column in two: parts over each other are one column
    const boxes: Rect[] = [];
    for (const b of columns.map((c) => pathBox(mapPath(c, (x, y) => [x * cos + y * sin, -x * sin + y * cos]))).sort((a, b) => a.xmin - b.xmin)) {
      const last = boxes.at(-1), mid = (b.xmin + b.xmax) / 2;
      if (last && mid - (last.xmin + last.xmax) / 2 < 0.4 * (last.xmax - last.xmin)) boxes[boxes.length - 1] = union(last, b)!;
      else boxes.push(b);
    }
    // three columns: what else is large in the path is no text
    const long = (b: Rect) => b.ymax - b.ymin;
    const three = [...boxes].sort((a, b) => long(b) - long(a)).slice(0, COLUMNS.length).sort((a, b) => a.xmin - b.xmin);
    const words = three.map((b, i) => {
      const x = (b.xmin + b.xmax) / 40, y = (b.ymin + b.ymax) / 40, tall = long(b) / 20, wide = (b.xmax - b.xmin) / 20;
      return lettering(COLUMNS[i]!, { ...letters, size: wide * 0.98, width: tall - 1.6, turn: (t * 180) / Math.PI + 90, x: x * cos - y * sin, y: x * sin + y * cos });
    });
    out = over(out, [...columns.map((c) => solid([c], PAPER)), ...words], k + 1);
  }
  return out;
}

/** The contours that no other one of them holds. */
function outermost(contours: readonly PathData[]): PathData[] {
  const boxes = contours.map(pathBox);
  return contours.filter((_, i) => !boxes.some((o, k) => {
    const b = boxes[i]!;
    return k !== i && o.xmin <= b.xmin && o.ymin <= b.ymin && o.xmax >= b.xmax && o.ymax >= b.ymax;
  }));
}

/** The turn (radians) near `about` (degrees) at which the longest of `columns` is the narrowest. */
function turnOf(columns: readonly number[][], about: number): number {
  const tall = columns.reduce((m, c) => (c.length > m.length ? c : m));
  let best = 0, least = Infinity;
  for (let d = about - 12; d <= about + 12; d += 0.5) {
    const a = (d * Math.PI) / 180, b = pathBox(mapPath(tall, (x, y) => [x * Math.cos(a) + y * Math.sin(a), 0]));
    if (b.xmax - b.xmin < least) { least = b.xmax - b.xmin; best = a; }
  }
  return best;
}
