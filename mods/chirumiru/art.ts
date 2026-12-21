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
 *  the stage edge. The jaw of that part is the jaw of Marisa beside her (shape 417), moved: so the rest of the face is
 *  Marisa's too, with the same width, eyes and laugh (`MARISA`), and the hair, the red tube and the loop of the bow at
 *  the right go round it. The fringe ends just over the eyes, as Marisa's. The bow, the collar and the sleeve follow the
 *  small Reimu of the movie (shape 331, 51.8 s). Her neck is narrower than her jaw, with the shadow of the chin on it,
 *  and dark hair behind it; so the neckline of the movie at the left (x -19 to 7) goes under the new collar. The light
 *  comes from the left. The edits take away the lines along the cut. `REIMU_UNDER` draws under the hair of the movie
 *  (after path `after`), `REIMU_FACE`, the laugh and `REIMU_HAIR` on top of all. Px of the shape. */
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

/** The closed eyes and the laugh of Marisa beside her (shape 417: the tongue, the lips, the eyes), and their way to the
 *  face of Reimu, twips: there the jaw of the movie at the left goes on in the outline of Marisa's face. */
const MARISA = { char: 417, paths: [39, 40, 41], move: [370, -390] } as const;

type Ink = 'rim' | 'red' | 'dark' | 'white' | 'grey' | 'hair' | 'shine' | 'skin' | 'shade';
const REIMU_FILLS: Readonly<Record<Ink, Rgba>> = {
  rim: [255, 255, 255, 255], red: [249, 70, 70, 255], dark: [179, 47, 47, 255], white: [255, 255, 255, 255], grey: [216, 226, 231, 255],
  hair: [17, 17, 17, 255], shine: [51, 51, 51, 255], skin: [216, 182, 137, 255], shade: [192, 164, 126, 255],
};
type Pen = 'rim' | 'red' | 'hair' | 'skin' | 'grey';
const REIMU_PENS: Readonly<Record<Pen, LineStyle>> = {
  rim: pen(200, [255, 255, 255, 255]), red: pen(40, [136, 47, 47, 255]), hair: pen(40, [34, 34, 34, 255]), skin: pen(40, [192, 164, 126, 255]),
  grey: pen(40, [131, 131, 131, 255]),
};
type Stroke = readonly ['fill', Ink, string] | readonly ['line', Pen, string];

/** The loop of the bow at the right, the hair at the right (the cap and the hair behind it), the lock under the red tube and
 *  the white sleeve. */
const BOW = 'M 7 -112 Q 44.3 -132 87.2 -145 Q 103 -149 118.9 -147 Q 109.8 -134 111 -122 Q 122.3 -104 116.6 -84 Q 111 -66 98.5 -48 Q 89.5 -62 69.1 -80 Q 42 -100 7 -112 Z';
const CAP = 'M 8 -113.6 Q 62 -109 85 -76 Q 102 -50 102 -12 Q 103 12 107 32 Q 110 46 119 56 Q 108 58 101 50 Q 105 74 95 96 L 60 96 L 40 -20 Z';
const LOCK = 'M 84 71 Q 73 98 74 122 Q 76 142 87 153 Q 89 146 92 142 Q 95 148 99 151 Q 109 126 106 100 Q 104 82 102 69 Z';
const SLEEVE = 'M 90 104 Q 104 94 120 102 Q 140 114 148 160 L 88 162 Z';
const REIMU_UNDER: readonly Stroke[] = [
  ['line', 'rim', BOW], ['line', 'rim', CAP], ['line', 'rim', LOCK], ['line', 'rim', SLEEVE], ['line', 'rim', 'M 4 146 L 80 150'],
  ['fill', 'red', BOW],
  // the lower part of the loop is in shadow, with a fold above it; the white band goes over both
  ['fill', 'dark', 'M 7 -112 Q 48.8 -112 73.7 -102 Q 96.3 -96 118.9 -98 Q 120 -92 116.6 -84 Q 111 -66 98.5 -48 Q 89.5 -62 69.1 -80 Q 42 -100 7 -112 Z'],
  ['fill', 'dark', 'M 110.4 -128 Q 89.5 -122 62.4 -122 Q 89.5 -126 112.1 -136 Z'],
  ['fill', 'white', 'M 89.5 -145.6 L 101.9 -147.6 Q 94 -132 97.4 -118 Q 104.2 -100 98.5 -84 Q 94 -70 87.2 -62 L 77.1 -73 Q 86.1 -86 86.1 -100 Q 81.6 -120 89.5 -145.6 Z'],
  ['line', 'red', BOW],
  ['fill', 'hair', CAP],
];
/** Under her eyes and her mouth. */
const REIMU_FACE: readonly Stroke[] = [
  // the sleeve
  ['fill', 'grey', SLEEVE],
  ['fill', 'white', 'M 90 104 Q 104 94 120 102 Q 128 107 134 118 Q 112 112 98 132 Z'],
  ['line', 'grey', SLEEVE],
  // the hair at the right behind the face
  ['fill', 'hair', 'M 8 -113.6 Q 62 -109 85 -76 Q 102 -50 102 -12 L 103 20 L 95 96 L 60 80 L 6 -50 Z'],
  // the hair behind her neck, from the jaw to the shoulders
  ['fill', 'hair', 'M -20 64.6 Q -13.6 70.9 -7.8 74.1 L 5 79 L 60 70 L 86 70 L 86 114 L -8 114 L -20 79 Z'],
  // the neck, with the shadow of the chin on it
  ['fill', 'skin', 'M 4 76 Q 6 89 0.5 99 L 23 119 L 47 98 Q 41 88 42 76 Z'],
  ['fill', 'shade', 'M 4 76 Q 5.6 86 3.6 93 Q 18 102 32 99 Q 39 97 43 91 Q 41.4 84 42 76 Z'],
  ['line', 'skin', 'M 4 80 Q 5.6 91 0.5 99 M 42 80 Q 41.4 90 47 98'],
  // the dress: its shoulders slope from the neck, and the collar goes round the neck to a point in front
  ['fill', 'dark', 'M 0.5 98 L 23 117 L 47 97 Q 62 103 94 107 L 96 160 L -0.5 160 L -0.5 140 Q -4 120 -10 103 Q -5 101 0.5 98 Z'],
  ['line', 'red', 'M 47 97 Q 62 103 94 107'],
  ['fill', 'red', 'M 1 96 Q 10 108 23 116 L 10 131 Q -4 119 -12 104 Q -6 101 1 96 Z M 46.5 95 Q 38 108 23 116 L 38 131 Q 55 119 67 105 Q 55 100 46.5 95 Z'],
  ['line', 'red', 'M -12 104 Q -6 101 1 96 Q 10 108 23 116 L 10 131 Q -4 119 -12 104 M 23 116 L 38 131 Q 55 119 67 105 Q 55 100 46.5 95 Q 38 108 23 116'],
  // the edge of the lock at the left (as the movie has it) over the collar
  ['fill', 'hair', 'M -20 79.5 L -18 79.5 Q -8.8 105 -1.9 133.2 L -1 142 L -10 140 Q -16 106 -27 79.5 Z'],
  ['line', 'hair', 'M -18 79.5 Q -8.8 105 -1.9 133.2 L -1.2 137'],
  // the face: the outline of Marisa's from her right cheek to the chin, then the jaw of the movie
  ['fill', 'skin', 'M 0 -16 L 78 -16 L 80.2 19.3 Q 79.1 27.4 79.1 34.6 Q 79.1 42.6 79.8 46.8 L 80.5 52.8 Q 80.5 66.2 56.8 76.8 Q 48.4 80.5 38.9 83.1 Q 30.7 85.3 27.2 85.3 Q 19.6 85.3 10 82 Q 0 78.6 -7.8 74.1 L 0 40 Z'],
  ['line', 'skin', 'M 80.2 19.3 Q 79.1 27.4 79.1 34.6 Q 79.1 42.6 79.8 46.8 L 80.5 52.8 Q 80.5 66.2 56.8 76.8 Q 48.4 80.5 38.9 83.1 Q 30.7 85.3 27.2 85.3 Q 19.6 85.3 10 82 Q 0 78.6 -7.8 74.1 Q -14 70.5 -19 65.9'],
];
/** Over them. */
const REIMU_HAIR: readonly Stroke[] = [
  // the edge of the red tube at the left, as the movie has it
  ['line', 'red', 'M -21 54 L -20.3 64 L -20 78 L -30 78'],
  // the fringe just over the eyes, with a longer lock between them (as Marisa's)
  ['fill', 'hair', 'M 0 -70 L -1.5 -14 L -0.6 -9 Q 3 0 10 6 Q 14 -2 16 -11 Q 24 9 40 23 Q 43 6 42 -9 Q 47 2 56 8 Q 60 0 61 -9 Q 68 6 80 21 L 90 21 L 90 -70 Z'],
  ['line', 'hair', 'M -12 20 L -0.6 -9 Q 3 0 10 6 Q 14 -2 16 -11 Q 24 9 40 23 Q 43 6 42 -9 Q 47 2 56 8 Q 60 0 61 -9 Q 68 6 80 21'],
  // the light on the top of her hair, and its outline
  ['fill', 'shine', 'M 6 -88 Q 34 -97 62 -74 Q 62 -66 59 -58 Q 57 -68 50 -76 Q 49 -65 43 -54 Q 41 -69 34 -81 Q 32 -73 26 -65 Q 25 -76 19 -83 Q 13 -87 6 -88 Z'],
  ['line', 'hair', 'M 8 -113.6 Q 62 -109 85 -76 Q 102 -50 102 -12 Q 103 12 107 32 Q 110 46 119 56 Q 108 58 101 50 Q 105 74 95 96'],
  // the lock at the side with its red tube
  ['fill', 'hair', LOCK],
  ['fill', 'shine', 'M 90 71 Q 82 98 83 122 Q 84 138 87 153 Q 76 142 74 122 Q 73 98 84 71 Z'],
  ['line', 'hair', LOCK],
  ['fill', 'dark', 'M 82 8 L 100 5.4 L 103 69.4 L 85 72 Z'],
  ['fill', 'red', 'M 82 8 L 90 6.8 L 93 70.8 L 85 72 Z'],
  ['fill', 'white', 'M 82.4 17 L 90.4 15.8 L 90.8 23.8 L 82.8 25 Z M 84.2 55 L 92.2 53.8 L 92.6 61.8 L 84.6 63 Z'],
  ['fill', 'grey', 'M 90.4 15.8 L 100.4 14.4 L 100.8 22.4 L 90.8 23.8 Z M 92.2 53.8 L 102.2 52.4 L 102.6 60.4 L 92.6 61.8 Z'],
  ['line', 'red', 'M 82 8 L 85 72 L 103 69.4 L 100 5.4'],
  ['fill', 'hair', 'M 70 -40 Q 70 -8 79 18 Q 82 27 87 34 Q 88 16 90 4 Q 95 14 101 21 Q 103 8 102 -8 L 94 -40 Z'],
  ['fill', 'shine', 'M 74 -50 Q 73 -14 81 12 Q 83 20 86 26 Q 86 10 83 -4 Q 78 -26 74 -50 Z'],
  ['fill', 'shine', 'M 82 -78 Q 95 -56 97 -26 Q 97 -8 99 6 Q 92 -2 90 -18 Q 90 -48 82 -78 Z'],
  ['line', 'hair', 'M 69 -52 Q 68 -12 79 18 Q 82 27 87 34 Q 88 16 90 4 Q 95 14 101 21 Q 103 8 102 -8'],
];

export function wholeReimu(doc: SwfDoc): Shape {
  const s = redraw(shapeOf(doc, REIMU.char, WHO), REIMU);
  const fills = Object.keys(REIMU_FILLS), pens = Object.keys(REIMU_PENS);
  const paths = (strokes: readonly Stroke[]) => strokes.map(([kind, style, d]): DrawPath => (kind === 'fill'
    ? { kind, style: s.fills.length + fills.indexOf(style), path: draw(d) }
    : { kind, style: s.lines.length + pens.indexOf(style), path: draw(d) }));
  const m = MARISA, marisa = shapeOf(doc, m.char, WHO), [dx, dy] = m.move;
  const laugh = m.paths.map((k, i): DrawPath => ({
    kind: 'fill', style: s.fills.length + fills.length + i, path: mapPath(marisa.paths[k]!.path, (x, y) => [x + dx, y + dy]),
  }));
  const under = paths(REIMU_UNDER), rims = under.filter((_p, i) => REIMU_UNDER[i]![1] === 'rim'), bow = under.filter((p) => !rims.includes(p));
  return padded({
    ...s,
    fills: [...s.fills, ...Object.values(REIMU_FILLS).map(solidFill), ...m.paths.map((k) => marisa.fills[marisa.paths[k]!.style]!)],
    lines: [...s.lines, ...Object.values(REIMU_PENS)],
    paths: [...rims, ...s.paths.slice(0, REIMU.after + 1), ...bow, ...s.paths.slice(REIMU.after + 1), ...paths(REIMU_FACE), ...laugh, ...paths(REIMU_HAIR)],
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
