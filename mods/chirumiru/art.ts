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

/** Reimu behind Marisa beside the spotlight (58.4 s, shape 416): the shape is the left part of her only, cut just
 *  past the stage edge. The jaw of that part is the jaw of Marisa beside her (shape 417), moved: so the face is
 *  Marisa's, with the same width, eyes and laugh (`MARISA`). It sits 11 px further left and 14 px higher than the jaw
 *  of the movie, so that it is under the crown of the hair; the jaw, the skin and the short lock of the movie at the
 *  left (x -23 to 9) go under the new parts. The hair, the red tube and the loop of the bow at the right go round the
 *  face. The fringe ends just over the eyes, as Marisa's. The bow, the collar and the sleeve follow the small Reimu
 *  of the movie (shape 331, 51.8 s). Her neck is narrower than her jaw, with the shadow of the chin on it, and dark
 *  hair behind it; so the neckline of the movie at the left (x -19 to 7) goes under the new collar. The light comes
 *  from the left. The edits take away the lines along the cut. `REIMU_UNDER` draws under the hair of the movie (after
 *  path `after`), `REIMU_FACE`, the laugh and `REIMU_HAIR` on top of all. Px of the shape. */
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
 *  face of Reimu, twips. */
const MARISA = { char: 417, paths: [39, 40, 41], move: [150, -670] } as const;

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
const BOW = 'M 7 -112 Q 41.4 -132 80.9 -145 Q 95.5 -149 110.1 -147 Q 101.7 -134 102.8 -122 Q 113.2 -104 108 -84 Q 102.8 -66 91.3 -48 Q 83 -62 64.2 -80 Q 39.2 -100 7 -112 Z';
const CAP = 'M 8 -113.6 Q 55.8 -109 76.2 -76 Q 93.2 -50 93.2 -12 Q 94.2 12 98.2 32 Q 101.2 46 110.2 56 Q 99.2 58 92.2 50 Q 96.2 74 86.2 96 L 54.1 96 L 36.3 -20 Z';
const LOCK = 'M 73 64 Q 62 91 63 115 Q 65 135 76 146 Q 78 139 81 135 Q 84 141 88 144 Q 98 119 95 93 Q 93 75 91 62 Z';
const SLEEVE = 'M 81.2 98.4 Q 95.2 88.4 111.2 96.4 Q 131.2 108.4 139.2 160 L 79.2 162 Z';
const REIMU_UNDER: readonly Stroke[] = [
  ['line', 'rim', BOW], ['line', 'rim', CAP], ['line', 'rim', LOCK], ['line', 'rim', SLEEVE], ['line', 'rim', 'M 4 146 L 80 150'],
  ['fill', 'red', BOW],
  // the lower part of the loop is in shadow, with a fold above it; the white band goes over both
  ['fill', 'dark', 'M 7 -112 Q 45.5 -112 68.5 -102 Q 89.3 -96 110.1 -98 Q 111.1 -92 108 -84 Q 102.8 -66 91.3 -48 Q 83 -62 64.2 -80 Q 39.2 -100 7 -112 Z'],
  ['fill', 'dark', 'M 102.3 -128 Q 83 -122 58 -122 Q 83 -126 103.8 -136 Z'],
  ['fill', 'white', 'M 83 -145.6 L 94.4 -147.6 Q 87.2 -132 90.3 -118 Q 96.6 -100 91.3 -84 Q 87.2 -70 80.9 -62 L 71.6 -73 Q 79.9 -86 79.9 -100 Q 75.7 -120 83 -145.6 Z'],
  ['line', 'red', BOW],
  ['fill', 'hair', CAP],
];
/** Under her eyes and her mouth. */
const REIMU_FACE: readonly Stroke[] = [
  // the sleeve
  ['fill', 'grey', SLEEVE],
  ['fill', 'white', 'M 81.2 98.4 Q 95.2 88.4 111.2 96.4 Q 119.2 101.4 125.2 112.4 Q 103.2 106.4 89.2 126.4 Z'],
  ['line', 'grey', SLEEVE],
  // the hair at the right behind the face
  ['fill', 'hair', 'M 8 -113.6 Q 55.8 -109 76.2 -76 Q 93.2 -50 93.2 -12 L 94.2 20 L 86.2 96 L 54.1 80 L 6 -50 Z'],
  // the hair behind her neck, from the jaw to the shoulders
  ['fill', 'hair', 'M -19.3 45 L 60 45 L 75 66 L 75 114 L -8 114 L -19.3 79.5 Z'],
  // the neck, with the shadow of the chin on it
  ['fill', 'skin', 'M -7 62 Q -5 75 -10.5 85 L 12 105 L 36 84 Q 30 74 31 62 Z'],
  ['fill', 'shade', 'M -7 62 Q -5.4 72 -7.4 79 Q 7 88 21 85 Q 28 83 32 77 Q 30.4 70 31 62 Z'],
  ['line', 'skin', 'M -7 66 Q -5.4 77 -10.5 85 M 31 66 Q 30.4 76 36 84'],
  // the dress: its shoulders slope from the neck, and the collar goes round the neck to a point in front
  ['fill', 'dark', 'M -10.5 84 L 12 103 L 36 83 Q 51 89 83 93 L 85 160 L -0.5 160 L -0.5 140 Q -4 120 -16 89 Q -16 87 -10.5 84 Z'],
  ['line', 'red', 'M 36 83 Q 51 89 83 93'],
  ['fill', 'red', 'M -10 82 Q -1 94 12 102 L -1 117 Q -15 105 -16 90 Q -16 87 -10 82 Z M 35.5 81 Q 27 94 12 102 L 27 117 Q 44 105 56 91 Q 44 86 35.5 81 Z'],
  ['line', 'red', 'M -16 90 Q -16 87 -10 82 Q -1 94 12 102 L -1 117 Q -15 105 -16 90 M 12 102 L 27 117 Q 44 105 56 91 Q 44 86 35.5 81 Q 27 94 12 102'],
  // the edge of the lock at the left (as the movie has it) over the collar
  ['fill', 'hair', 'M -20 79.5 L -18 79.5 Q -8.8 105 -1.9 133.2 L -1 142 L -10 140 Q -16 106 -27 79.5 Z'],
  ['line', 'hair', 'M -18 79.5 Q -8.8 105 -1.9 133.2 L -1.2 137'],
  // the face: the outline of Marisa's from her right cheek to the red tube at the left
  ['fill', 'skin', 'M -22 36.5 L -21.5 28 Q -21 6 -12.5 -23 L 67 -23 L 69.2 5.3 Q 68.1 13.4 68.1 20.6 Q 68.1 28.6 68.8 32.8 L 69.5 38.8 Q 69.5 52.2 45.8 62.8 Q 37.4 66.5 27.9 69.1 Q 19.7 71.3 16.2 71.3 Q 8.6 71.3 -6 64.5 Q -14.6 60.5 -19.3 57.6 L -21 40 Z'],
  ['line', 'skin', 'M 69.2 5.3 Q 68.1 13.4 68.1 20.6 Q 68.1 28.6 68.8 32.8 L 69.5 38.8 Q 69.5 52.2 45.8 62.8 Q 37.4 66.5 27.9 69.1 Q 19.7 71.3 16.2 71.3 Q 8.6 71.3 -6 64.5 Q -14.6 60.5 -19.3 57.6'],
];
/** Over them. */
const REIMU_HAIR: readonly Stroke[] = [
  // the edge of the red tube at the left, as the movie has it
  ['line', 'red', 'M -22.4 34 L -20.2 62.5 L -20 78 L -30 78'],
  // the fringe just over the eyes, with a longer lock between them (as Marisa's)
  ['fill', 'hair', 'M -8 -70 L -14 -28 L -12.5 -23 Q -8 -14 -1 -8 Q 3 -16 5 -25 Q 13 -5 29 9 Q 32 -8 31 -23 Q 36 -12 45 -6 Q 49 -14 50 -23 Q 57 -8 69 7 L 79 7 L 79 -70 Z'],
  ['line', 'hair', 'M -22 36.5 L -21.5 28 Q -21 6 -12.5 -23 Q -8 -14 -1 -8 Q 3 -16 5 -25 Q 13 -5 29 9 Q 32 -8 31 -23 Q 36 -12 45 -6 Q 49 -14 50 -23 Q 57 -8 69 7'],
  // the light on the top of her hair, and its outline
  ['fill', 'shine', 'M -0.6 -88 Q 27.4 -97 55.4 -74 Q 55.4 -66 52.4 -58 Q 50.4 -68 43.4 -76 Q 42.4 -65 36.4 -54 Q 34.4 -69 27.4 -81 Q 25.4 -73 19.4 -65 Q 18.4 -76 12.4 -83 Q 6.4 -87 -0.6 -88 Z'],
  ['line', 'hair', 'M 8 -113.6 Q 55.8 -109 76.2 -76 Q 93.2 -50 93.2 -12 Q 94.2 12 98.2 32 Q 101.2 46 110.2 56 Q 99.2 58 92.2 50 Q 96.2 74 86.2 96'],
  // the lock at the side with its red tube
  ['fill', 'hair', LOCK],
  ['fill', 'shine', 'M 79 64 Q 71 91 72 115 Q 73 131 76 146 Q 65 135 63 115 Q 62 91 73 64 Z'],
  ['line', 'hair', LOCK],
  ['fill', 'dark', 'M 71 1 L 89 -1.6 L 92 62.4 L 74 65 Z'],
  ['fill', 'red', 'M 71 1 L 79 -0.2 L 82 63.8 L 74 65 Z'],
  ['fill', 'white', 'M 71.4 10 L 79.4 8.8 L 79.8 16.8 L 71.8 18 Z M 73.2 48 L 81.2 46.8 L 81.6 54.8 L 73.6 56 Z'],
  ['fill', 'grey', 'M 79.4 8.8 L 89.4 7.4 L 89.8 15.4 L 79.8 16.8 Z M 81.2 46.8 L 91.2 45.4 L 91.6 53.4 L 81.6 54.8 Z'],
  ['line', 'red', 'M 71 1 L 74 65 L 92 62.4 L 89 -1.6'],
  ['fill', 'hair', 'M 59 -47 Q 59 -15 68 11 Q 71 20 76 27 Q 77 9 79 -3 Q 84 7 90 14 Q 92 1 91 -15 L 83 -47 Z'],
  ['fill', 'shine', 'M 63 -57 Q 62 -21 70 5 Q 72 13 75 19 Q 75 3 72 -11 Q 67 -33 63 -57 Z'],
  ['fill', 'shine', 'M 73.5 -78 Q 86.2 -56 88.2 -26 Q 88.2 -8 90.2 6 Q 83.2 -2 81.2 -18 Q 81.2 -48 73.5 -78 Z'],
  ['line', 'hair', 'M 58 -59 Q 57 -19 68 11 Q 71 20 76 27 Q 77 9 79 -3 Q 84 7 90 14 Q 92 1 91 -15'],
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
