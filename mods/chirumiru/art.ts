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
 *  the stage edge. The rest is drawn here from what that part gives. The top of her head (x -1.5) and the low point of
 *  her jaw (x 18) give the middle line: her head leans a little to Marisa, so the loop of the bow and the red tube at
 *  the right sit higher than those at the left. The fringe (a gap with a short lock in it), the collar and the sleeve
 *  follow the small Reimu of the movie (shape 331, 51.8 s), the eyes and the mouth have the size and the forms of
 *  Marisa's (417). Her neck is narrower than her jaw, with the shadow of the chin on it, and dark hair behind it; so
 *  the neckline of the movie at the left (x -19 to 7) goes under the new collar. The light comes from the left. The
 *  edits take away the lines along the cut. `REIMU_UNDER` draws under the hair of the movie (after path `after`),
 *  `REIMU_OVER` on top of all. Px of the shape. */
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

type Ink = 'rim' | 'red' | 'dark' | 'white' | 'grey' | 'hair' | 'shine' | 'skin' | 'shade' | 'eye' | 'lip' | 'tongue';
const REIMU_FILLS: Readonly<Record<Ink, Rgba>> = {
  rim: [255, 255, 255, 255], red: [249, 70, 70, 255], dark: [179, 47, 47, 255], white: [255, 255, 255, 255], grey: [216, 226, 231, 255],
  hair: [17, 17, 17, 255], shine: [51, 51, 51, 255], skin: [216, 182, 137, 255], shade: [192, 164, 126, 255], eye: [51, 51, 51, 255], lip: [131, 97, 82, 255], tongue: [255, 128, 128, 255],
};
type Pen = 'rim' | 'red' | 'hair' | 'skin' | 'grey';
const REIMU_PENS: Readonly<Record<Pen, LineStyle>> = {
  rim: pen(200, [255, 255, 255, 255]), red: pen(40, [136, 47, 47, 255]), hair: pen(40, [34, 34, 34, 255]), skin: pen(40, [192, 164, 126, 255]),
  grey: pen(40, [131, 131, 131, 255]),
};
type Stroke = readonly ['fill', Ink, string] | readonly ['line', Pen, string];

/** The loop of the bow at the right, the hair at the right (the cap and the hair behind it), the lock under the red tube and
 *  the white sleeve. */
const BOW = 'M 7 -112 Q 40 -132 78 -145 Q 92 -149 106 -147 Q 98 -134 99 -122 Q 109 -104 104 -84 Q 99 -66 88 -48 Q 80 -62 62 -80 Q 38 -100 7 -112 Z';
const CAP = 'M 8 -113.6 Q 50 -111 71 -80 Q 87 -54 87 -14 Q 88 10 94 32 Q 97 46 107 56 Q 96 58 88 50 Q 92 74 82 96 L 60 96 L 40 -20 Z';
const LOCK = 'M 58 73 Q 49 100 51 122 Q 53 142 64 153 Q 66 146 69 142 Q 72 148 76 151 Q 86 126 82 100 Q 80 84 77 71 Z';
const SLEEVE = 'M 74 100 Q 90 90 106 98 Q 126 110 134 156 L 72 158 Z';
const REIMU_UNDER: readonly Stroke[] = [
  ['line', 'rim', BOW], ['line', 'rim', CAP], ['line', 'rim', LOCK], ['line', 'rim', SLEEVE], ['line', 'rim', 'M 4 146 L 60 150'],
  ['fill', 'red', BOW],
  // the lower part of the loop is in shadow, with a fold above it; the white band goes over both
  ['fill', 'dark', 'M 7 -112 Q 44 -112 66 -102 Q 86 -96 106 -98 Q 107 -92 104 -84 Q 99 -66 88 -48 Q 80 -62 62 -80 Q 38 -100 7 -112 Z'],
  ['fill', 'dark', 'M 98.5 -128 Q 80 -122 56 -122 Q 80 -126 100 -136 Z'],
  ['fill', 'white', 'M 80 -145.6 L 91 -147.6 Q 84 -132 87 -118 Q 93 -100 88 -84 Q 84 -70 78 -62 L 69 -73 Q 77 -86 77 -100 Q 73 -120 80 -145.6 Z'],
  ['line', 'red', BOW],
  ['fill', 'hair', CAP],
];
const REIMU_OVER: readonly Stroke[] = [
  // the sleeve
  ['fill', 'grey', SLEEVE],
  ['fill', 'white', 'M 74 100 Q 90 90 106 98 Q 114 103 120 114 Q 98 108 84 128 Z'],
  ['line', 'grey', SLEEVE],
  // the hair at the right behind the face
  ['fill', 'hair', 'M 8 -113.6 Q 50 -111 71 -80 Q 87 -54 87 -14 L 88 20 L 82 96 L 60 80 L 6 -50 Z'],
  // the hair behind her neck, from the jaw to the shoulders
  ['fill', 'hair', 'M -20 64.6 Q -13.6 70.9 -7.8 74.1 L 5 79 L 52 60 L 62 74 L 62 110 L -8 110 L -20 79 Z'],
  // the neck, with the shadow of the chin on it
  ['fill', 'skin', 'M 3 72 Q 4 84 -1 94 L 18 114 L 39 93 Q 34 83 35 72 Z'],
  ['fill', 'shade', 'M 3 72 Q 3.6 80 2 87 Q 14 97 26 94 Q 33 92 36 86 Q 34.6 79 35 72 Z'],
  ['line', 'skin', 'M 3 76 Q 3.6 86 -1 94 M 35 76 Q 34.4 85 39 93'],
  // the dress: its shoulders slope from the neck, and the collar goes round the neck to a point in front
  ['fill', 'dark', 'M -1 93 L 18 112 L 39 92 Q 52 98 78 101 L 80 156 L -0.5 156 L -0.5 140 Q -4 120 -10 101 Q -6 97 -1 93 Z'],
  ['line', 'red', 'M 39 92 Q 52 98 78 101'],
  ['fill', 'red', 'M -0.5 91 Q 7 103 18 111 L 5 126 Q -7 114 -14 100 Q -7 96 -0.5 91 Z M 38.5 90 Q 31 103 18 111 L 33 126 Q 48 114 58 100 Q 47 95 38.5 90 Z'],
  ['line', 'red', 'M -14 100 Q -7 96 -0.5 91 Q 7 103 18 111 L 5 126 Q -7 114 -14 100 M 18 111 L 33 126 Q 48 114 58 100 Q 47 95 38.5 90 Q 31 103 18 111'],
  // the edge of the lock and of the red tube at the left (as the movie has them) over the collar and the hair
  ['fill', 'hair', 'M -20 79.5 L -18 79.5 Q -8.8 105 -1.9 133.2 L -1 142 L -10 140 Q -16 106 -27 79.5 Z'],
  ['line', 'hair', 'M -18 79.5 Q -8.8 105 -1.9 133.2 L -1.2 137'],
  ['line', 'red', 'M -20.3 66 L -20 78 L -30 78'],
  // the face
  ['fill', 'skin', 'M 12 -50 L 32 -50 L 60 -20 L 58 46 Q 57 61 47 70 Q 34 80 18 80.6 Q 8 80.6 -1.5 77.3 L 1 40 L 9 -34 Z'],
  ['line', 'skin', 'M -19 65.9 Q -14 70.5 -7.8 74.1 Q -1.6 77.8 5 79.4 Q 11 80.8 18 80.6 Q 34 80 47 70 Q 57 61 58 46'],
  // her closed eyes and her laugh
  ['fill', 'eye', 'M -12 36 L -12.6 31 Q -6 21 1 21 Q 8 21.5 13 31 L 12.6 37 Q 6 29 0 29 Q -6 29 -12 36 Z'],
  ['fill', 'eye', 'M 26 35.5 L 25.4 30 Q 32 19 40 19 Q 48 19.5 54 29 L 53.6 35.5 Q 47 27.5 40 27.5 Q 33 27.5 26 35.5 Z'],
  ['fill', 'lip', 'M -7 46.5 Q 18 51.5 41 45 Q 38 73 18 74.8 Q -2 73 -7 46.5 Z'],
  ['fill', 'tongue', 'M -3.4 50 Q 18 54.3 37 48.6 Q 33 70.5 17 71.8 Q 1 70 -3.4 50 Z'],
  // the fringe: a short lock over the forehead, two long ones at the right
  ['fill', 'hair', 'M 0 -70 L 3 -36 L 9.8 -35.5 L 11.5 -40 Q 13 -27 20 -14 Q 24 -26 26 -38 Q 32 -14 43 6 Q 44 -10 43 -24 Q 49 -4 59 15 L 74 20 L 74 -70 Z'],
  ['line', 'hair', 'M -12 20 L 9.8 -35.5 L 11.5 -40 Q 13 -27 20 -14 Q 24 -26 26 -38 Q 32 -14 43 6 Q 44 -10 43 -24 Q 49 -4 59 15'],
  // the light on the top of her hair, and its outline
  ['fill', 'shine', 'M -2 -90 Q 24 -99 50 -78 Q 50 -70 47 -62 Q 45 -72 39 -79 Q 38 -68 33 -58 Q 31 -73 24 -83 Q 22 -75 17 -68 Q 16 -78 10 -85 Q 5 -89 -2 -90 Z'],
  ['fill', 'shine', 'M 68 -82 Q 80 -60 82 -28 Q 82 6 89 34 Q 78 14 75 -16 Q 75 -52 68 -82 Z'],
  ['line', 'hair', 'M 8 -113.6 Q 50 -111 71 -80 Q 87 -54 87 -14 Q 88 10 94 32 Q 97 46 107 56 Q 96 58 88 50 Q 92 74 82 96'],
  // the lock at the side with its red tube
  ['fill', 'hair', LOCK],
  ['fill', 'shine', 'M 65 73 Q 58 100 59 122 Q 60 138 64 153 Q 53 142 51 122 Q 49 100 58 73 Z'],
  ['line', 'hair', LOCK],
  ['fill', 'dark', 'M 55 8 L 76 5 L 79 71 L 58 74 Z'],
  ['fill', 'red', 'M 55 8 L 64 6.7 L 67 72.7 L 58 74 Z'],
  ['fill', 'white', 'M 55.5 17 L 64.4 15.7 L 64.8 23.7 L 55.8 25 Z M 57.3 56 L 66.2 54.7 L 66.6 62.7 L 57.6 64 Z'],
  ['fill', 'grey', 'M 64.4 15.7 L 76.5 14 L 76.8 22 L 64.8 23.7 Z M 66.2 54.7 L 78.2 53 L 78.6 61 L 66.6 62.7 Z'],
  ['line', 'red', 'M 55 8 L 58 74 L 79 71 L 76 5'],
  ['fill', 'hair', 'M 50 -40 Q 50 -10 58 16 Q 61 26 66 33 Q 67 16 69 4 Q 74 14 81 21 Q 83 8 82 -8 L 74 -40 Z'],
  ['fill', 'shine', 'M 54 -52 Q 52 -16 61 12 Q 63 19 65 25 Q 65 10 62 -4 Q 57 -26 54 -52 Z'],
  ['line', 'hair', 'M 50 -54 Q 48 -14 58 16 Q 61 26 66 33 Q 67 16 69 4 Q 74 14 81 21 Q 83 8 82 -8'],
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
