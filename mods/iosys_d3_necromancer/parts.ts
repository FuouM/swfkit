// The parts of single shapes of Heartful Necromancer that the wide picture needs and that no general rule gives. All of
// it comes from the art of the movie.
import type { DrawPath, PathData, Shape } from '../../src/format/doc';
import { clipPath, fillGrid, withBounds } from '../iosys_d3_nekomiko/edges';
import { mapPath, pathBox, rect, subpaths } from '../kit';
import { goOn, open, part, pushOut } from './art';

/** The dots of the second cooking sign: a slanted grid. The dots that the edge cut go, and the grid goes on. */
export function dots(s: Shape): Shape {
  const p = s.paths[0]!;
  const sizes = subpaths(p.path).map((c) => { const b = pathBox(c); return Math.min(b.xmax - b.xmin, b.ymax - b.ymin); });
  const full = Math.max(...sizes) - 20;
  const whole = subpaths(p.path).filter((_c, i) => sizes[i]! >= full);
  const area = { xmin: -5000, xmax: 18400, ymin: -1600, ymax: 13200 };
  return withBounds(s, [{ ...p, path: [...whole, ...fillGrid(whole, area, 1500)].flat() }]);
}

/** The room of Satori: the windows of the two side walls end at the edge of the stage (`cut`), and nothing is behind
 *  them. The walls run to the vanishing point `at`, so the same window `k` times as large about that point is the next
 *  window of the wall. A post like that at the end of the wall stands between the two. The movie draws the shape half
 *  clear, so no two parts may overlap: each part is cut at the edge of the next one. All numbers are px. */
const ROOM = { at: [297, 214] as const, k: 1.9, left: 142, right: 440, cut: [10.2, 583.7] as const, post: 24, foot: 352, slope: 0.454, window: [7, 10, 11, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32], floor: 1, wood: 22, line: 31 };
export function room(s: Shape): Shape {
  const [cx, cy] = ROOM.at, { k, cut: [x0, x1], post } = ROOM;
  const clip = (paths: readonly DrawPath[], lo: number, hi: number) => paths.flatMap((p) => {
    const c = clipPath(clipPath(p, 1, Math.round(lo * 20)), -1, Math.round(hi * 20));
    return c.path.length ? [c] : [];
  });
  // the floor ends just under the band
  const own = pushOut(s, 'b', 400, 60, (n) => n === ROOM.floor);
  const next = part(s, (b, n) => ROOM.window.includes(n) && (b.xmax <= ROOM.left * 20 || b.xmin >= ROOM.right * 20), (x, y) => [cx * 20 + (x - cx * 20) * k, cy * 20 + (y - cy * 20) * k]);
  /** The outline of an area from the points of the left side (px), and the same area at the right side. */
  const sides = (pts: readonly (readonly [number, number])[]) => [pts, pts.map(([x, y]) => [x0 + x1 - x, y] as const)].map((ps) =>
    [...ps, ps[0]!].flatMap(([x, y], n) => [n ? 1 : 0, Math.round(x * 20), Math.round(y * 20)]));
  const out = x0 - post, foot = (x: number) => ROOM.foot + (x0 - x) * ROOM.slope;
  const posts = sides([[out, -300], [x0, -300], [x0, foot(x0)], [out, foot(out)]]);
  const floors = sides([[x0, foot(x0)], [x0, 700], [-400, 700], [-400, foot(-400)]]);
  return withBounds(s, [
    ...clip(next, -400, out), ...clip(next, x0 + x1 - out, 1000), ...clip(own.paths, x0, x1),
    { ...s.paths[ROOM.floor]!, path: floors.flat() },
    { ...s.paths[ROOM.wood]!, path: posts.flat() }, { ...s.paths[ROOM.line]!, path: posts.flat() },
  ]);
}

/** The wall behind the table: it goes on at both sides, and the post goes up out of the picture. Its two edges replace
 *  the unfinished ends of the lines there (all lines that reach over y `top`). */
const POST = { path: 2, x: [389, 401] as const, top: 45, down: [265, 63] as const };
export function wall(s: Shape): Shape {
  const wide = open(goOn(goOn(s, 'l', 17, 200), 'r', 526, 200), 't', [POST.path]);
  const edges = POST.x.flatMap((x, n) => [0, x * 20, -12000, 1, x * 20, POST.down[n]! * 20]);
  return { ...wide, paths: wide.paths.map((p) => (p.kind === 'line' ? { ...p, path: [...subpaths(p.path).filter((c) => pathBox(c).ymin > POST.top * 20).flat(), ...edges] } : p)) };
}

/** The field of the three sisters: the bush at the left ends in an upright cut. The bush at the right, seen in a
 *  mirror, takes its place. `bushes`: the paths of the bushes, `mid`: the middle between the two (px). */
export interface Field { bushes: readonly number[]; mid: number }
export function field(s: Shape, { bushes, mid }: Field): Shape {
  return withBounds(s, s.paths.map((p, k) => {
    if (!bushes.includes(k)) return p;
    const right = subpaths(p.path).filter((c) => pathBox(c).xmin > mid * 20).flat();
    return { ...p, path: [...right, ...mapPath(right, (x, y) => [Math.round(mid * 40 - x), y])] };
  }));
}

/** The guest on the bench: her stocking ends in a cut at its foot. It goes on `by` px in its own direction, white with
 *  its shade, and the short lines at the cut go. `at`: the ends of the shade and of the white at the cut. */
const STOCKING = { shade: 5, white: 6, rim: 7, cut: 15, at: [[184, 259], [203, 266.5], [221.5, 266]] as const, by: [56, 48] as const };
export function stocking(s: Shape): Shape {
  const [dx, dy] = STOCKING.by, [a, b, c] = STOCKING.at;
  const quad = (p: readonly [number, number], q: readonly [number, number]) =>
    [p, q, [q[0] + dx, q[1] + dy], [p[0] + dx, p[1] + dy], p].flatMap(([x, y], n) => [n ? 1 : 0, Math.round(x! * 20), Math.round(y! * 20)]);
  const of = (k: number, path: PathData): DrawPath => ({ ...s.paths[k]!, path });
  return withBounds(s, [
    of(STOCKING.rim, quad([a[0] - 1.6, a[1]], [c[0] + 1.6, c[1]])), ...s.paths.filter((_p, k) => k !== STOCKING.cut),
    of(STOCKING.shade, quad(a, b)), of(STOCKING.white, quad(b, c)),
  ]);
}

/** The dress of Satori ends in a cut over her knees. The lines of its folds part under the cut: a ground in the colour
 *  of the folds is under them. */
const DRESS = { fold: 7, at: [[169, 286], [302, 286], [302, 350], [109, 350]] as const };
export function dress(s: Shape): Shape {
  const path = [...DRESS.at, DRESS.at[0]].flatMap(([x, y], n) => [n ? 1 : 0, x * 20, y * 20]);
  return withBounds(s, [{ ...s.paths[DRESS.fold]!, path }, ...s.paths]);
}

/** The room of the guest: the black frame (path 14) goes, and a wall in the colour of the wood is behind its gaps. */
export function bench(s: Shape): Shape {
  const wood = s.paths[0]!;
  return withBounds(s, [{ ...wood, path: rect({ xmin: -4000, xmax: 14000, ymin: 0, ymax: 9000 }) }, ...s.paths.filter((_p, k) => k !== 14)]);
}

/** A row of cinema seats. The movie draws only a part of its last seat (all contours past x `last`), and the wide
 *  picture shows one seat more. Both come from the seat before (contours in the box `seat`), moved by `step` px along the
 *  row. */
const SEATS = { seat: { x0: 365, x1: 531, y0: 197, y1: 377 }, step: [160, 38] as const, last: 510, y: 234 };
export function seats(s: Shape): Shape {
  const { seat, step: [dx, dy] } = SEATS;
  const more = (n: number) => part(
    s, (b) => b.xmin >= seat.x0 * 20 && b.xmax <= seat.x1 * 20 && b.ymin >= seat.y0 * 20 && b.ymax <= seat.y1 * 20,
    (x, y) => [x + dx * 20 * n, y + dy * 20 * n],
  );
  const own = s.paths.map((p) => ({ ...p, path: subpaths(p.path).filter((c) => { const b = pathBox(c); return b.xmin < SEATS.last * 20 || b.ymin < SEATS.y * 20 || b.ymax > 410 * 20; }).flat() }));
  return withBounds(s, [...more(2), ...more(1), ...own]);
}

/** The slope of Cirno without the frame round its sky (path 1) and without the lines that close it at the cut (the
 *  contours of path 6 that end at y 430..464 px or stay at x 1..3 px). */
export function slope(s: Shape): Shape {
  const paths = s.paths.map((p, k) => (k !== 6 ? p : {
    ...p, path: subpaths(p.path).filter((c) => { const b = pathBox(c); return b.xmax > 60 && !(b.ymin >= 429 * 20 && b.ymax >= 459 * 20); }).flat(),
  }));
  return { ...s, paths: paths.filter((_p, k) => k !== 1) };
}

/** Orin and the Aki sisters from behind (sunset): their cuts are at different heights. The points at a cut (y0..y1 in
 *  the box x0..x1, px) go down `by` px. The dress goes on to the right. The lines along the cuts go. The leaf in the hair
 *  (its colour is `leaf`, its lines are between the x of `leafX`) is whole: hair in the colour `hair` is under it. */
const SUNSET = {
  cuts: [{ x0: -1, x1: 107.5, y0: 249, y1: 267 }, { x0: 107.5, x1: 230, y0: 262, y1: 268 }, { x0: 358, x1: 700, y0: 253.5, y1: 271 }],
  by: 70, dress: 654, leaf: 226, leafX: [368, 417.5] as const, hair: 196, under: { xmin: 367, xmax: 420, ymin: 250, ymax: 320 },
};
export function sunset(s: Shape): Shape {
  const at = (x: number, y: number) => SUNSET.cuts.some((c) => x >= c.x0 * 20 && x <= c.x1 * 20 && y >= c.y0 * 20 && y <= c.y1 * 20);
  const paths = s.paths.flatMap((p): DrawPath[] => {
    const fill = p.kind === 'line' ? undefined : s.fills[p.style];
    const red = fill?.type === 'solid' ? fill.color[0] : -1;
    if (red === SUNSET.leaf) return [p];
    if (fill) return [
      { ...p, path: mapPath(p.path, (x, y) => [x >= SUNSET.dress * 20 ? x + 4000 : x, at(x, y) ? y + SUNSET.by * 20 : y]) },
      ...(red === SUNSET.hair ? [{ ...p, path: rect({ xmin: SUNSET.under.xmin * 20, xmax: SUNSET.under.xmax * 20, ymin: SUNSET.under.ymin * 20, ymax: SUNSET.under.ymax * 20 }) }] : []),
    ];
    // a line from the art to the cut goes on down, a line along the cut goes
    const out: number[] = [];
    let x0 = 0, y0 = 0;
    for (let k = 0; k < p.path.length;) {
      const op = p.path[k]!, n = op === 2 ? 5 : 3, x = p.path[k + n - 2]!, y = p.path[k + n - 1]!;
      const leaf = x > SUNSET.leafX[0] * 20 && x < SUNSET.leafX[1] * 20, off = at(x, y) || x >= SUNSET.dress * 20;
      const from = at(x0, y0) || x0 >= SUNSET.dress * 20;
      if (op && leaf && !(off && from && Math.abs(y - y0) < 10)) out.push(...p.path.slice(k, k + n));
      else if (!op || (off && from)) out.push(0, x, y);
      else {
        // from the cut into the art, or from the art to the cut
        if (from) out.push(0, x0 >= SUNSET.dress * 20 ? x0 + 4000 : x0, at(x0, y0) ? y0 + SUNSET.by * 20 : y0, 1, x0, y0);
        out.push(...p.path.slice(k, k + n));
        if (off && !leaf) out.push(1, x >= SUNSET.dress * 20 ? x + 4000 : x, at(x, y) ? y + SUNSET.by * 20 : y);
      }
      x0 = x; y0 = y; k += n;
    }
    return [{ ...p, path: out }];
  });
  return withBounds(s, paths);
}

/** The hills at the end: past the cuts of the art their feet and the trees under them part. The dark of the wood is
 *  behind them there. */
export function hills(s: Shape): Shape {
  const dark = (x0: number, x1: number) => rect({ xmin: x0 * 20, xmax: x1 * 20, ymin: 200 * 20, ymax: 515 * 20 });
  return withBounds(s, [{ ...s.paths[2]!, path: [...dark(-160, 30), ...dark(530, 720)] }, ...s.paths]);
}

/** The corridor that rushes by: its two ends come into the wide picture when its loop starts again. The part between two
 *  pillars at the other end of the corridor goes on there. All numbers are px, `stub` is the path of a bright bit of wall
 *  at the left end, which goes. */
const CORRIDOR = { left: [-2325.1, -1357.1], right: [-458.5, 508.5], ends: [-2325.05, 508.45], stub: 0 } as const;
export function corridor(s: Shape): Shape {
  const piece = ([x0, x1]: readonly [number, number], to: number) => part(s, (b) => b.xmin >= x0 * 20 && b.xmax <= x1 * 20, (x, y) => [x + (to - x0) * 20, y]);
  const [l0, l1] = CORRIDOR.left;
  return withBounds(s, [...piece(CORRIDOR.left, CORRIDOR.ends[0] - (l1 - l0)), ...piece(CORRIDOR.right, CORRIDOR.ends[1]), ...s.paths.filter((_p, k) => k !== CORRIDOR.stub)]);
}
