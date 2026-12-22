// Art that the 16:9 picture of Overdrive needs and that the movie does not have: the sides of the stage hid the ends
// of some figures and rooms, so the artist left them out. `sideArt` gives the shapes of the movie with the missing
// parts. The new parts have the colours and the pens of the shape, and go on from its own lines.
import type { DrawPath, FillStyle, LineStyle, PathData, Rgba, Shape, SwfDoc } from '../../src/format/doc';
import { union } from '../../src/geom';
import { mapShape, pathBox, rect, shapeOf, subpaths, type Move } from '../kit';

const WHO = 'overdrive wide';

/** A path from drawing commands in px: `M x y`, `L x y`, `Q cx cy x y`, `Z` (back to the start of the contour). */
export function draw(d: string): PathData {
  const out: PathData = [];
  let start: readonly number[] = [0, 0];
  for (const [, op, args] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const n = args!.trim().split(/[\s,]+/).filter(Boolean).map((v) => Math.round(Number(v) * 20));
    if (n.some(Number.isNaN) || n.length !== { M: 2, L: 2, Q: 4, Z: 0 }[op as 'M']) throw new Error(`${WHO}: bad drawing command ${op}${args}`);
    if (op === 'M') start = n;
    if (op === 'Z') out.push(1, start[0]!, start[1]!);
    else out.push(op === 'M' ? 0 : op === 'L' ? 1 : 2, ...n);
  }
  return out;
}

/** Shape `s` with the box of its paths. */
const boxed = (s: Shape): Shape => ({ ...s, bounds: s.paths.reduce((b, p) => (p.path.length ? union(b, pathBox(p.path)) ?? b : b), s.bounds) });

/** Path `k` of shape `s` with the run of numbers `from` (px, op codes as numbers) changed to `to`. Throws when the
 *  path does not have it. */
export function edit(s: Shape, k: number, from: string, to: string): Shape {
  const a = draw(from), b = draw(to), p = s.paths[k]!.path;
  const near = (i: number, j: number) => Math.abs((p[i + j] ?? Infinity) - a[j]!) <= 1; // `from` is rounded to 0.1 px
  const at = p.findIndex((_v, i) => a.every((_w, j) => near(i, j)));
  if (at < 0) throw new Error(`${WHO}: path ${k} is not as the mod expects it`);
  return { ...s, paths: s.paths.map((dp, n) => (n === k ? { ...dp, path: [...p.slice(0, at), ...b, ...p.slice(at + a.length)] } : dp)) };
}

type Stroke = readonly ['fill', Rgba, string] | readonly ['line', string];

/** The dark pen of the outlines, `w` twips wide. */
const pen = (w: number): LineStyle => ({
  width: w, color: [83, 80, 90, 255], startCap: 'round', endCap: 'round', join: 'round', miter: 3,
  noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
});

/** Shape `s` with `strokes` drawn before its path `at` (default: over all). */
function add(s: Shape, strokes: readonly Stroke[], at = s.paths.length): Shape {
  const fills: FillStyle[] = [...s.fills], lines: LineStyle[] = [...s.lines, pen(20)];
  const more = strokes.map((t): DrawPath => {
    if (t[0] === 'line') return { kind: 'line', style: lines.length - 1, path: draw(t[1]) };
    fills.push({ type: 'solid', color: t[1] });
    return { kind: 'fill', style: fills.length - 1, path: draw(t[2]) };
  });
  return boxed({ ...s, fills, lines, paths: [...s.paths.slice(0, at), ...more, ...s.paths.slice(at)] });
}

/** The close-up of the angry white-haired girl (67 s): her shirt ends upright just past the stage. The shoulder goes on
 *  from the edge of the collar over her hair, with the seam of the sleeve and the shade on its outer side, as in the
 *  shot of the two players. */
const shoulder = (s: Shape): Shape => add(s, [
  ['fill', [237, 231, 231, 255], 'M 160.5 131.3 L 162.5 130.3 Q 180 123.5 198 134 Q 216 146 225 172 Q 230 188 232 208 L 160.5 208 Z'],
  ['fill', [205, 190, 190, 255], 'M 203 137.7 Q 217 149 225 172 Q 230 188 232 208 L 211 208 Q 213 166 203 137.7 Z'],
  ['line', 'M 162.5 130.3 Q 180 123.5 198 134 Q 216 146 225 172 Q 230 188 232 208'],
  ['line', 'M 175 127.6 Q 164 148 165 208'],
], 12);

/** The close-up of the black-haired girl (69 s): her hair and the robe end upright. The hair goes on down with the
 *  slope of its outline, and the shoulder of the robe gets a round edge in front of it. */
const longHair = (s: Shape): Shape => add(s, [
  ['fill', [79, 77, 85, 255], 'M -139 58 L -147.4 82.5 Q -158 113 -164 146 Q -169 178 -170 240 L -161 240 Q -162 197 -158 179 Q -154.5 163.5 -145 160.8 L -145 82 Z'],
  ['line', 'M -147.4 82.5 Q -158 113 -164 146 Q -169 178 -170 240'],
  ['line', 'M -145 160.8 Q -154.5 163.5 -158 179 Q -162 197 -161 240'],
]);

/** The two players (70 s): the hair of both ends flat above the bottom of the picture. It goes on behind them. */
function players(s: Shape): Shape {
  let r = edit(s, 53, 'L -290 103 L -289.5 101.5 Q -260.4 102.5 -231.6 100.3', 'M -231.6 100.3');
  r = edit(r, 2, 'L 273.9 88 Q 250.6 83.5 226.8 85.5', 'M 226.8 85.5');
  return add(r, [
    ['fill', [79, 77, 85, 255], 'M -291 40 L -289.9 93.8 Q -289 136 -279 172 L -250 172 L -250 40 Z'],
    ['line', 'M -289.9 93.8 Q -289 136 -279 172'],
    ['line', 'M -282 70 Q -283 116 -273 160'],
    ['fill', [153, 171, 193, 255], 'M 245 60 L 278 60 L 277.5 89 Q 277 116 270 146 L 245 146 Z'],
    ['line', 'M 277.5 89 Q 277 116 270 146'],
  ], 0);
}

/** The small girl in the room of the knocked-out players (76 s): the hair down her back ends flat and upright at the
 *  height of her elbow. It goes on down behind her, out of the picture. */
function backHair(s: Shape): Shape {
  let r = edit(s, 14, 'Q 67.1 -34.4 66.5 -32 L 66.5 57.5 Q 44.3 61.8 27.1 47.9', 'M 27.1 47.9');
  r = edit(r, 8, 'L 27.6 149.1 L 41 150', '');
  r = add(r, [['line', 'M 65 -54.6 Q 73 10 73 88 Q 73 132 63 172']]);
  return add(r, [
    ['fill', [153, 171, 193, 255], 'M 15 20 L 50 -54.6 L 65 -54.6 Q 73 10 73 88 Q 73 132 63 172 L 15 172 Z'],
    ['line', 'M 38 62 Q 47 104 45 160'],
    ['line', 'M 58 44 Q 62 92 55 140'],
  ], 0);
}

/** The girl with the bat under the moon (38 s): the bat and the bushes behind her end past the stage, and they come into the
 *  picture when the shot zooms out. They go on to the left (px). */
const BAT = 100;
function bat(s: Shape): Shape {
  const parts = new Set([22, 25, 26]); // the wood, its shade and the outline
  const bushes = mapShape(s, (x, y) => [x < -299 * 20 ? x - BAT * 20 : x, y], (k) => k === 2);
  return mapShape(bushes, (x, y) => [x < -250 * 20 && y > 40 * 20 && y < 60 * 20 ? x - BAT * 20 : x, y], (k) => parts.has(k));
}

/** The room of the doctor: the green curtain ends a little past the stage, and in the wide shot the wall, the floor
 *  and the ceiling (paths 0 to 2) end at the left. The folds from `x0` to the end `x1` of the curtain (px) repeat at its
 *  right. `cloth`, `dark` and `edge`: the paths of the cloth, of its dark folds and of the outline. `border`: the
 *  outline at the end of the curtain. `left`: the new left end of the paths 0 to 2 (px). */
export function room(s: Shape, [x0, x1]: readonly [number, number], [cloth, dark, edge]: readonly [number, number, number], border: string, left?: number): Shape {
  const period = (x1 - x0) * 20;
  let r = edit(s, edge, border, '');
  if (left !== undefined) {
    const xmin = s.bounds.xmin;
    const out: Move = (x, y) => [x < xmin + 20 ? left * 20 : x, y];
    r = mapShape(r, out, (k) => k < 3);
  }
  const { ymin, ymax } = pathBox(r.paths[cloth]!.path);
  const folds = subpaths(r.paths[dark]!.path).filter((c) => pathBox(c).xmin > x0 * 20 - 1);
  const more = rect({ xmin: x1 * 20, xmax: x1 * 20 + period, ymin, ymax });
  const added: DrawPath[] = [
    { ...r.paths[cloth]!, path: more },
    { ...r.paths[dark]!, path: folds.flatMap((c) => c.map((v, i) => v + (isX(c, i) ? period : 0))) },
  ];
  return boxed({ ...r, paths: [...r.paths.slice(0, edge), ...added, ...r.paths.slice(edge)] });
}

/** True when number `i` of the path data `c` is an x. */
function isX(c: PathData, i: number): boolean {
  for (let k = 0; k < c.length;) {
    const n = c[k] === 2 ? 2 : 1;
    if (i < k + 1 + n * 2) return i > k && (i - k) % 2 === 1;
    k += 1 + n * 2;
  }
  return false;
}

/** The lines of a burst (one line each, from the inner to the outer end): the outer ends go out by `more` px. */
export function longer(s: Shape, more: number): Shape {
  const paths = s.paths.map((dp) => ({
    ...dp,
    path: subpaths(dp.path).flatMap((c) => {
      if (c.length !== 6) throw new Error(`${WHO}: a line of the burst has ${c.length} numbers`);
      const [, x0, y0, , x1, y1] = c as [number, number, number, number, number, number];
      const k = 1 + (more * 20) / Math.hypot(x1 - x0, y1 - y0);
      return [0, x0, y0, 1, Math.round(x0 + (x1 - x0) * k), Math.round(y0 + (y1 - y0) * k)];
    }),
  }));
  return boxed({ ...s, paths });
}

/** The shapes of the movie with the art past the sides of the stage, by character id. */
/** The hills under the moon (31 s): the right one ends upright past the stage. Its slope goes on down, and lower hills
 *  follow it to the side of the ground. */
const hills = (s: Shape): Shape => boxed(edit(s, 3, 'Q 682.7 410.6 708.15 427.85 L 708.15 545.25',
  'Q 682.7 410.6 708.15 427.85 Q 760 462 815 478 Q 850 487 890 478 Q 940 466 1000 470 L 1000 545.25'));

export function sideArt(doc: SwfDoc): Map<number, Shape> {
  const s = (id: number) => shapeOf(doc, id, WHO);
  return new Map([
    [51, hills(s(51))],
    [263, bat(s(263))],
    [334, shoulder(s(334))],
    [339, longHair(s(339))],
    [341, players(s(341))],
    [382, backHair(s(382))],
    [462, room(s(462), [174, 287], [9, 10, 11], 'L 287 186.2 L 303 181', -840)],
    [556, room(s(556), [355.4, 487.6], [9, 8, 10], 'L 487.6 228.9 L 506.4 222.9')],
    [509, longer(s(509), 120)],
    [510, longer(s(510), 120)],
  ]);
}
