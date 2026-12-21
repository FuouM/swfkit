// Art that the 16:9 picture of chirumiru needs and that the movie does not have: the bars and the stage edges hid the
// ends of some figures, so the artist left them out. Each function gives a shape of the movie with the missing part.
// The new parts are drawn in the colours and pens of the movie, or taken from another shape of it (a ribbon).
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

/** A path from drawing commands in px: `M x y`, `L x y`, `Q cx cy x y`, `Z` (back to the start of the contour). */
export function draw(d: string): PathData {
  const out: PathData = [];
  let start: readonly [number, number] = [0, 0];
  for (const [, op, args] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const n = args!.trim().split(/[\s,]+/).filter(Boolean).map((v) => Math.round(Number(v) * 20));
    if (n.some(Number.isNaN) || n.length !== { M: 2, L: 2, Q: 4, Z: 0 }[op as 'M']) throw new Error(`${WHO}: bad drawing command ${op}${args}`);
    if (op === 'M') start = [n[0]!, n[1]!];
    out.push(...(op === 'Z' ? [1, ...start] : [op === 'M' ? 0 : op === 'L' ? 1 : 2, ...n]));
  }
  return out;
}

/** Reimu behind Marisa beside the spotlight (58.4 s, shape 416): the shape is the left part of her only, cut just past
 *  the stage edge. The rest is drawn here for her pose: she laughs with Marisa, her head turned a little to the left.
 *  So the middle of her face is left of the middle of her head, her left eye (at the right) is the larger one, and
 *  the hair at the right is wide. The light comes from the left, as on Marisa. The edits take away the lines along
 *  the cut. `under` draws under the hair of the movie (after path `after`), `over` on top of all. Px of the shape. */
const REIMU = {
  char: 416,
  edits: [
    // the fringe: its line stops at the middle of the forehead, where the new fringe goes on
    { path: 14, from: [1, 196, -711, 2, 290, -1462, 224, -2220], to: [1, 196, -711] },
    {
      path: 15,
      from: [0, 196, -711, 2, 269, 159, 179, 1026, 1, 121, 1594, 1, 100, 1589, 1, 103, 1728, 1, 111, 1821, 1, 140, 1840, 1, 20, 2900, 1, -19, 2876, 1, -20, 2880],
      to: [],
    },
    { path: 15, from: [0, 100, 1520, 1, 100, 1589], to: [] },
    { path: 15, from: [1, 111, 1821, 1, 120, 1860], to: [1, 111, 1821] },
    { path: 15, from: [0, -20, 2852, 1, -19, 2876, 1, -20, 2875], to: [] },
  ],
  after: 6,
} as const;

type Ink = 'rim' | 'red' | 'dark' | 'white' | 'grey' | 'hair' | 'shine' | 'skin' | 'eye' | 'lip' | 'tongue';
const REIMU_FILLS: Readonly<Record<Ink, Rgba>> = {
  rim: [255, 255, 255, 255], red: [249, 70, 70, 255], dark: [179, 47, 47, 255], white: [255, 255, 255, 255], grey: [216, 226, 231, 255],
  hair: [17, 17, 17, 255], shine: [51, 51, 51, 255], skin: [216, 182, 137, 255], eye: [51, 51, 51, 255], lip: [131, 97, 82, 255], tongue: [255, 128, 128, 255],
};
type Pen = 'rim' | 'red' | 'hair' | 'skin';
const REIMU_PENS: Readonly<Record<Pen, LineStyle>> = {
  rim: pen(200, [255, 255, 255, 255]), red: pen(40, [136, 47, 47, 255]), hair: pen(40, [34, 34, 34, 255]), skin: pen(40, [192, 164, 126, 255]),
};
type Stroke = readonly ['fill', Ink, string] | readonly ['line', Pen, string];

const BOW = 'M 14 -106 Q 36 -122 66 -129 Q 92 -135 114 -129 Q 107 -121 108 -111 Q 116 -90 110 -68 Q 104 -46 86 -20 Q 76 -40 58 -56 Q 34 -80 14 -106 Z';
const KNOT = 'M -1 -111 L 0.5 -118 Q 9 -119.5 18 -117 L 20 -109 Z';
const BACK = 'M 9 -113 Q 46 -113 66 -88 Q 82 -66 85 -34 Q 84 14 91 48 Q 96 78 92 112 Q 84 100 76 80 L 70 128 L 40 128 L 44 40 L 9 -30 Z';
const LOCK = 'M 57 80 Q 50 104 53 124 Q 57 146 72 150 Q 84 138 83 112 Q 82 94 77 77 Z';
const REIMU_UNDER: readonly Stroke[] = [
  ['line', 'rim', BOW], ['line', 'rim', KNOT], ['line', 'rim', BACK], ['line', 'rim', LOCK], ['line', 'rim', 'M 4 146 L 60 148'],
  ['fill', 'red', BOW],
  // the shadow of her head on the loop (the light is at the left), a fold, the white band
  ['fill', 'dark', 'M 14 -106 Q 52 -116 74 -92 Q 92 -70 86 -20 Q 76 -40 58 -56 Z'],
  ['fill', 'dark', 'M 109 -106 Q 90 -100 64 -108 Q 90 -112 108 -116 Z'],
  ['fill', 'white', 'M 95 -132.4 L 103 -131.3 Q 97 -116 101 -100 Q 104 -80 97 -62 Q 91 -46 82 -28 L 78 -36 Q 88 -52 92 -70 Q 96 -88 92 -104 Q 90 -120 95 -132.4 Z'],
  ['line', 'red', BOW],
  ['fill', 'dark', KNOT], ['line', 'red', KNOT],
  ['fill', 'hair', BACK],
];
const REIMU_OVER: readonly Stroke[] = [
  // the back of her hair, its light and strands
  ['fill', 'hair', 'M 9 -113 Q 46 -113 66 -88 Q 82 -66 85 -34 L 84 20 L 50 30 L 8 -30 Z'],
  ['fill', 'shine', 'M 66 -86 Q 78 -64 80 -34 Q 82 4 85 26 Q 76 0 74 -30 Q 72.6 -60 66 -86 Z'],
  ['fill', 'shine', 'M 80 42 Q 83 58 82 78 Q 76 60 80 42 Z'],
  ['line', 'hair', 'M 9 -113 Q 46 -113 66 -88 Q 82 -66 85 -34 Q 84 14 91 48 Q 96 78 92 112 Q 84 100 77 80'],
  // the dress, the neck and the face
  ['fill', 'dark', 'M 2 92 L 9 93 L 50 70 L 66 92 L 64 150 L -0.5 150 L -0.5 140 Z'],
  ['fill', 'skin', 'M 9 -40 L 52 -10 L 51 40 Q 49 60 48 72 L 9 93 L 5.5 91 L 1 86 L 1 40 Z'],
  ['line', 'red', 'M 0 87.1 L 9 93 L 50 71'],
  ['line', 'skin', 'M -1.5 77.3 Q 2 78.6 5 79.4 Q 14 81.5 24 78 Q 42 71 49 50'],
  // her closed eyes and her laugh
  ['fill', 'eye', 'M -14 43 Q -11 32 -3 32 Q 4 32 7 42 Q 2 37 -3 37 Q -9 37 -14 43 Z'],
  ['fill', 'eye', 'M 17 42 Q 21 29.5 31 29.5 Q 41 30 45 43 Q 38 35.5 31 35 Q 24 35 17 42 Z'],
  ['fill', 'lip', 'M -7 52 Q 6 56 23 50.5 Q 22 70 9 71.5 Q -4 71 -7 52 Z'],
  ['fill', 'tongue', 'M -3.5 55.5 Q 7 58.5 19.5 54.5 Q 17.5 67.5 8.5 68.5 Q -1 68 -3.5 55.5 Z'],
  // the fringe
  ['fill', 'hair', 'M 0 -60 L 3 -36 L 9.8 -35.5 Q 14 -10 22 9 Q 24 -6 25 -16 Q 29 6 38 22 Q 40 6 40 -8 Q 44 14 53 34 L 60 20 L 60 -60 Z'],
  ['line', 'hair', 'M 9.8 -35.5 Q 14 -10 22 9 Q 24 -6 25 -16 Q 29 6 38 22 Q 40 6 40 -8 Q 44 14 53 34'],
  // the lock at the side with its red tube
  ['fill', 'hair', LOCK],
  ['fill', 'shine', 'M 62 82 Q 56 104 60 124 Q 62 138 70 146 Q 57 142 53 124 Q 50 104 57 80 Z'],
  ['line', 'hair', LOCK],
  ['fill', 'dark', 'M 52 12 L 73 8 L 79 77 L 57 82 Z'],
  ['fill', 'red', 'M 52 12 L 61 10 L 67 80 L 57 82 Z'],
  ['fill', 'white', 'M 52.6 21 L 61.7 19 L 62.5 27 L 53.3 29 Z M 55.5 63 L 65.3 61 L 66 68.5 L 56.2 70.5 Z'],
  ['fill', 'grey', 'M 61.7 19 L 73.7 16.5 L 74.4 24.5 L 62.5 27 Z M 65.3 61 L 77.5 58.5 L 78.2 66 L 66 68.5 Z'],
  ['line', 'red', 'M 52 12 L 57 82 L 79 77 L 73 8'],
  ['fill', 'hair', 'M 40 -66 Q 47 -20 52 12 Q 55 28 63 38 Q 63 20 66 8 Q 70 18 77 24 Q 78 -10 74 -40 L 60 -80 Z'],
  ['fill', 'shine', 'M 50 -56 Q 48 -20 54 8 Q 57 24 61 31 Q 61 14 58 -4 Q 53 -28 50 -56 Z'],
  ['line', 'hair', 'M 46 -58 Q 45 -20 52 12 Q 55 28 63 38 Q 63 20 66 8 Q 70 18 77 24 Q 78 4 76 -18'],
];

export function wholeReimu(doc: SwfDoc): Shape {
  const s = redraw(shapeOf(doc, REIMU.char, WHO), REIMU);
  const fills = Object.keys(REIMU_FILLS), pens = Object.keys(REIMU_PENS);
  const paths = (strokes: readonly Stroke[]) => strokes.map(([kind, style, d]): DrawPath => (kind === 'fill'
    ? { kind, style: s.fills.length + fills.indexOf(style), path: draw(d) }
    : { kind, style: s.lines.length + pens.indexOf(style), path: draw(d) }));
  const under = paths(REIMU_UNDER), rims = under.filter((_p, i) => REIMU_UNDER[i]![1] === 'rim'), bow = under.filter((p) => !rims.includes(p));
  return padded({
    ...s,
    fills: [...s.fills, ...Object.values(REIMU_FILLS).map(solidFill)],
    lines: [...s.lines, ...Object.values(REIMU_PENS)],
    paths: [...rims, ...s.paths.slice(0, REIMU.after + 1), ...bow, ...s.paths.slice(REIMU.after + 1), ...paths(REIMU_OVER)],
  }, 100);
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
