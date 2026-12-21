// Art that the 16:9 picture of chirumiru needs and that the movie does not have: the bars and the stage edges hid the
// ends of some figures, so the artist left them out. Each function gives a shape of the movie with the missing part.
// The new parts are made of the art of the movie (a mirrored half, a ribbon or a face of another shape), so they have
// its colours, lines and forms.
import type { DrawPath, FillStyle, LineStyle, PathData, Rgba, Shape, SwfDoc } from '../../src/format/doc';
import { union } from '../../src/geom';
import { mapPath, pathBox, shapeOf, subpaths, type Move } from '../kit';

const WHO = 'chirumiru wide';

/** Changes of the path data of a shape: in path `path`, the run of numbers `from` becomes `to`. */
export interface Redraw { char: number; edits: readonly { path: number; from: readonly number[]; to: readonly number[] }[] }

/** Shape `s` with the box of its paths. */
const boxed = (s: Shape): Shape => ({ ...s, bounds: s.paths.reduce((b, p) => (p.path.length ? union(b, pathBox(p.path)) ?? b : b), s.bounds) });

/** Shape `s` with the edits of `r`. Throws when a `from` is not in its path. */
export function redraw(s: Shape, r: Redraw): Shape {
  const paths = [...s.paths];
  for (const { path: k, from, to } of r.edits) {
    const p = paths[k]!.path;
    const at = p.findIndex((_v, i) => from.every((v, j) => p[i + j] === v));
    if (at < 0) throw new Error(`${WHO}: path ${k} of shape ${r.char} is not as the mod expects it`);
    paths[k] = { ...paths[k]!, path: [...p.slice(0, at), ...to, ...p.slice(at + from.length)] };
  }
  return boxed({ ...s, paths });
}

/** A path through whole twips. */
const whole = (f: Move): Move => (x, y) => {
  const [a, b] = f(x, y);
  return [Math.round(a), Math.round(b)];
};

/** A closed contour through `points`. */
const polygon = (points: readonly (readonly [number, number])[]): PathData => {
  const [first, ...rest] = points as [readonly [number, number], ...(readonly [number, number])[]];
  return [0, ...first, ...[...rest, first].flatMap(([x, y]) => [1, x, y])];
};

const solidFill = (color: Rgba): FillStyle => ({ type: 'solid', color });
const pen = (width: number, color: Rgba): LineStyle => ({
  width, color, startCap: 'round', endCap: 'round', join: 'round', miter: 3,
  noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
});

/** Shape `s` that is `k` times larger about `at` (twips of the shape), with its fills. `keep`: a contour (path index
 *  and box) that stays as it is, with the fill of its path. `top`: the top edge of path 0 (the sky: a linear gradient,
 *  its first colour goes on above it) goes up to here. */
export function zoomed(s: Shape, k: number, [ax, ay]: readonly [number, number], top: number, keep: (path: number, width: number) => boolean = () => false): Shape {
  const zoom: Move = whole((x, y) => [ax + (x - ax) * k, ay + (y - ay) * k]);
  const fills = [...s.fills];
  const paths = s.paths.flatMap((p, n): DrawPath[] => {
    if (p.kind !== 'fill') return [{ ...p, path: mapPath(p.path, zoom) }];
    const kept: PathData[] = [], grown: PathData[] = [];
    for (const c of subpaths(p.path)) {
      const b = pathBox(c);
      (keep(n, b.xmax - b.xmin) ? kept : grown).push(c);
    }
    const out: DrawPath[] = [];
    if (kept.length) out.push({ ...p, path: kept.flat() });
    if (grown.length) {
      const f = s.fills[p.style]!;
      let style = p.style;
      if (f.type !== 'solid') {
        const m = f.matrix;
        style = fills.length;
        fills.push({ ...f, matrix: { a: m.a * k, b: m.b * k, c: m.c * k, d: m.d * k, tx: ax + (m.tx - ax) * k, ty: ay + (m.ty - ay) * k } });
      }
      let path = mapPath(grown.flat(), zoom);
      if (n === 0) {
        const y0 = pathBox(path).ymin;
        path = mapPath(path, (x, y) => [x, y === y0 ? Math.min(y0, top) : y]);
      }
      out.push({ ...p, style, path });
    }
    return out;
  });
  return boxed({ ...s, fills, paths });
}

/** Upright stripes (one fill) that go on: a copy of all stripes `period` twips to each side, and all are `k` times
 *  longer about the middle of the shape. The stripes of the movie keep their place and width. */
export function moreStripes(s: Shape, period: number, k: number): Shape {
  const paths = s.paths.map((p) => ({
    ...p, path: [-period, 0, period].flatMap((dx) => mapPath(p.path, whole((x, y) => [x + dx, y * k]))),
  }));
  return boxed({ ...s, paths });
}

/** Reimu behind Marisa beside the spotlight (58.4 s, shape 416): the shape is her left half only, cut down the middle of
 *  her face just past the stage edge. Her right half is the left one mirrored about `axis`. The edits take away the
 *  lines along the cut. `gaps` close the seam at her collar, face and chin (after the path `after` and its mirror), and
 *  her face gets the closed eyes and the mouth of Marisa in the same shot (shape 417). */
const REIMU = {
  char: 416,
  axis: 200,
  edits: [
    { path: 14, from: [1, 196, -711, 2, 290, -1462, 224, -2220], to: [1, 200, -711] },
    {
      path: 15,
      from: [0, 196, -711, 2, 269, 159, 179, 1026, 1, 121, 1594, 1, 100, 1589, 1, 103, 1728, 1, 111, 1821, 1, 140, 1840, 1, 20, 2900, 1, -19, 2876, 1, -20, 2880],
      to: [],
    },
    { path: 15, from: [0, 100, 1520, 1, 100, 1589], to: [] },
    { path: 15, from: [1, 111, 1821, 1, 120, 1860], to: [1, 111, 1821, 1, 200, 1862] },
    { path: 15, from: [0, -20, 2852, 1, -19, 2876, 1, -20, 2875], to: [] },
    // the line of the chin goes on to the axis
    { path: 16, from: [0, 100, 1589, 2, -32, 1556], to: [0, 200, 1601, 2, 150, 1601, 100, 1589, 2, -32, 1556] },
  ],
  gaps: [
    { after: 8, style: 6, points: [[100, -2215], [300, -2215], [300, -900], [200, -700], [100, -900]] },
    { after: 10, style: 8, points: [[90, 1800], [310, 1800], [420, 2900], [-20, 2900]] },
    { after: 13, style: 11, points: [[150, -600], [250, -600], [330, 1000], [300, 1589], [289, 1821], [200, 1862], [111, 1821], [100, 1589], [70, 1000]] },
  ] as readonly { after: number; style: number; points: readonly (readonly [number, number])[] }[],
  face: {
    from: 417,
    /** The eye at the left of Marisa (contour 2 of path 41), its middle and where it goes: `dx` to each side of the
     *  axis, at `y`. */
    eye: { path: 41, contour: 2, middle: [-153, 807], dx: 300, y: 640, s: 0.85 },
    /** The mouth: the lips and the inside (path 40, then 39). */
    mouth: { paths: [40, 39], middle: [282, 1770], y: 1130, s: 0.62 },
  },
} as const;

export function wholeReimu(doc: SwfDoc): Shape {
  const s = redraw(shapeOf(doc, REIMU.char, WHO), REIMU), marisa = shapeOf(doc, REIMU.face.from, WHO);
  const { axis, gaps, face: { eye, mouth } } = REIMU;
  const flip: Move = (x, y) => [2 * axis - x, y];
  const paths = s.paths.flatMap((p, n): DrawPath[] => [
    p, { ...p, path: mapPath(p.path, flip) },
    ...gaps.filter((g) => g.after === n).map((g): DrawPath => ({ kind: 'fill', style: g.style, path: polygon(g.points) })),
  ]);
  const fills = [...s.fills];
  const add = (index: number, path: PathData) => {
    const p = marisa.paths[index]!;
    fills.push(marisa.fills[p.style]!);
    paths.push({ kind: 'fill', style: fills.length - 1, path });
  };
  const arc = subpaths(marisa.paths[eye.path]!.path)[eye.contour]!;
  const left = mapPath(arc, whole((x, y) => [axis - eye.dx + (x - eye.middle[0]) * eye.s, eye.y + (y - eye.middle[1]) * eye.s]));
  add(eye.path, [...left, ...mapPath(left, flip)]);
  for (const k of mouth.paths) {
    add(k, mapPath(marisa.paths[k]!.path, whole((x, y) => [axis + (x - mouth.middle[0]) * mouth.s, mouth.y + (y - mouth.middle[1]) * mouth.s])));
  }
  return boxed({ ...s, fills, paths });
}

/** The ribbon of Cirno in her close up at 80 s (shape 550): the bar hid the top of her head, and the shape has no
 *  ribbon. She gets the ribbon of shape 468 (66 s: the same view of her head): its two fills and its line, `s` times
 *  larger, turned by `turn` (radians), with its knot (`knot`, twips of shape 468) at `at` (twips of shape 550), under
 *  the other paths. `ink` is the wide dark outline of her shape, `rim` the white one of the shape under her (549). */
const RIBBON = {
  char: 550, under: 549, from: 468, fills: [20, 21], line: 22, knot: [-240, -2240], at: [-640, -3560], s: 1.75, turn: 0.06,
  pen: 60, ink: 220, rim: 420,
} as const;

/** The two shapes of the close up with the ribbon: Cirno and the white outline under her. */
export function ribbon(doc: SwfDoc): { cirno: Shape; outline: Shape } {
  const r = RIBBON;
  const s = shapeOf(doc, r.char, WHO), under = shapeOf(doc, r.under, WHO), from = shapeOf(doc, r.from, WHO);
  const c = Math.cos(r.turn) * r.s, n = Math.sin(r.turn) * r.s;
  const place = (k: number) => mapPath(from.paths[k]!.path, whole((x, y) => {
    const dx = x - r.knot[0], dy = y - r.knot[1];
    return [r.at[0] + c * dx - n * dy, r.at[1] + n * dx + c * dy];
  }));
  const line = from.paths[r.line]!, dark = s.fills[s.paths[0]!.style]!;
  if (line.kind !== 'line' || dark.type !== 'solid') throw new Error(`${WHO}: the ribbon is not as the mod expects it`);
  const cirno: Shape = {
    ...s,
    fills: [...s.fills, ...r.fills.map((k) => from.fills[from.paths[k]!.style]!)],
    lines: [...s.lines, pen(r.ink, dark.color), pen(r.pen, from.lines[line.style]!.color)],
    paths: [
      { kind: 'line', style: s.lines.length, path: place(r.line) },
      ...r.fills.map((k, i): DrawPath => ({ kind: 'fill', style: s.fills.length + i, path: place(k) })),
      { kind: 'line', style: s.lines.length + 1, path: place(r.line) },
      ...s.paths,
    ],
  };
  const white: Rgba = [255, 255, 255, 255];
  const outline: Shape = {
    ...under,
    fills: [...under.fills, solidFill(white)],
    lines: [...under.lines, pen(r.rim, white)],
    paths: [...under.paths, { kind: 'line', style: under.lines.length, path: place(r.line) }],
  };
  return { cirno: padded(cirno, r.ink / 2), outline: padded(outline, r.rim / 2) };
}

/** Shape `s` with a box that holds lines `pad` twips wide on each side. */
function padded(s: Shape, pad: number): Shape {
  const b = boxed(s).bounds;
  return { ...s, bounds: { xmin: b.xmin - pad, xmax: b.xmax + pad, ymin: b.ymin - pad, ymax: b.ymax + pad } };
}
