// Tools for art that the movie cut with a straight edge at the side of the stage. They change a shape past the cut
// only: the art inside the stage keeps its points.
import type { DrawPath, PathData, Rect, Shape } from '../../src/format/doc';
import { union } from '../../src/geom';
import { mapPath, pathBox, subpaths } from '../kit';

/** A segment of a contour from (`x0`, `y0`) to (`x`, `y`), a curve when it has a control point. */
interface Seg { x0: number; y0: number; cx?: number; cy?: number; x: number; y: number }

function segments(c: PathData): Seg[] {
  const out: Seg[] = [];
  let x0 = c[1]!, y0 = c[2]!;
  for (let k = 3; k < c.length;) {
    const curve = c[k] === 2, n = curve ? 5 : 3;
    const x = c[k + n - 2]!, y = c[k + n - 1]!;
    out.push(curve ? { x0, y0, cx: c[k + 1]!, cy: c[k + 2]!, x, y } : { x0, y0, x, y });
    x0 = x; y0 = y; k += n;
  }
  return out;
}

const segData = (s: Seg): number[] => (s.cx === undefined ? [1, s.x, s.y] : [2, s.cx, s.cy!, s.x, s.y]);

export function withBounds(s: Shape, paths: DrawPath[]): Shape {
  return { ...s, paths, bounds: paths.reduce<Rect>((b, p) => (p.path.length ? union(b, pathBox(p.path)) ?? b : b), s.bounds) };
}

/** Shape `s` with its cut edge at x `edge` moved out by `by`: `dir` -1 for the left side (the points with an x at most
 *  `edge` are on the cut), 1 for the right side. Each line and curve that ends at the cut goes on in its own
 *  direction, so a slanted line stays straight. Two edges of a part that meet on the way out end there in a point.
 *  `pick`: the paths to change (default: all). */
export function extendEdge(s: Shape, dir: -1 | 1, edge: number, by: number, pick?: (k: number) => boolean): Shape {
  const on = (x: number) => (dir < 0 ? x <= edge : x >= edge);
  /** The rise per twip outwards of the segment that ends on the cut at (`x`, `y`) and comes from (`fx`, `fy`). */
  const slope = (x: number, y: number, fx: number, fy: number) => {
    const dx = (x - fx) * dir;
    return dx < 40 ? 0 : (y - fy) / dx;
  };
  const slopeIn = (g: Seg) => (g.cx !== undefined && Math.abs(g.x - g.cx) >= 40 ? slope(g.x, g.y, g.cx, g.cy!) : slope(g.x, g.y, g.x0, g.y0));
  const slopeOut = (g: Seg) => (g.cx !== undefined && Math.abs(g.x0 - g.cx) >= 40 ? slope(g.x0, g.y0, g.cx, g.cy!) : slope(g.x0, g.y0, g.x, g.y));
  const fill = (c: PathData): PathData => {
    let segs = segments(c);
    const last = segs.at(-1);
    if (!last) return c;
    if (last.x !== c[1] || last.y !== c[2]) segs.push({ x0: last.x, y0: last.y, x: c[1]!, y: c[2]! });
    const cut = (g: Seg) => on(g.x0) && on(g.x);
    // start at a segment off the cut, so that no run of cut segments goes over the end of the contour
    const first = segs.findIndex((g, i) => !cut(g) && cut(segs[(i + 1) % segs.length]!));
    if (first < 0) return c;
    segs = [...segs.slice(first), ...segs.slice(0, first)];
    const out: number[] = [0, segs[0]!.x0, segs[0]!.y0];
    for (let i = 0; i < segs.length;) {
      const g = segs[i]!;
      if (!cut(g)) { out.push(...segData(g)); i++; continue; }
      let j = i;
      while (j + 1 < segs.length && cut(segs[j + 1]!)) j++;
      const a = segs[i]!, b = segs[j]!, next = segs[(j + 1) % segs.length]!;
      const sa = slopeIn(segs[i - 1]!), sb = slopeOut(next);
      const gap = b.y - a.y0, closing = sa - sb;
      const meet = closing !== 0 ? gap / closing : Infinity;
      if (meet > 0 && meet < by) out.push(1, Math.round(a.x0 + dir * meet), Math.round(a.y0 + sa * meet));
      else out.push(1, a.x0 + dir * by, Math.round(a.y0 + sa * by), 1, b.x + dir * by, Math.round(b.y + sb * by));
      out.push(1, b.x, b.y);
      i = j + 1;
    }
    return out;
  };
  const line = (c: PathData): PathData => {
    const segs = segments(c);
    const out: number[] = [];
    let open = false;
    segs.forEach((g, i) => {
      if (on(g.x0) && on(g.x)) { open = false; return; } // a line along the cut goes
      const prev = segs[i - 1], next = segs[i + 1];
      if (!open) {
        if (on(g.x0) && !(prev && !on(prev.x0))) out.push(0, g.x0 + dir * by, Math.round(g.y0 + slopeOut(g) * by), 1, g.x0, g.y0);
        else out.push(0, g.x0, g.y0);
      }
      out.push(...segData(g));
      open = true;
      if (on(g.x) && !(next && !on(next.x))) { out.push(1, g.x + dir * by, Math.round(g.y + slopeIn(g) * by)); open = false; }
    });
    return out;
  };
  return withBounds(s, s.paths.map((p, k) => (pick && !pick(k) ? p : {
    ...p, path: subpaths(p.path).flatMap((c) => (p.kind === 'line' ? line(c) : fill(c))),
  })));
}

/** The part of contour `c` with an x at least `x` (`dir` 1) or at most `x` (`dir` -1). A line gets open pieces. */
function clipContour(c: PathData, dir: -1 | 1, x: number, line: boolean): PathData {
  const inside = (v: number) => (v - x) * dir >= 0;
  const out: number[] = [];
  let pen = false;
  const to = (px: number, py: number) => { // the start of a piece
    if (!out.length || (line && !pen)) out.push(0, px, py);
    else if (!pen) out.push(1, px, py);
    pen = true;
  };
  const segs = segments(c);
  const last = segs.at(-1);
  if (!line && last && (last.x !== c[1] || last.y !== c[2])) segs.push({ x0: last.x, y0: last.y, x: c[1]!, y: c[2]! });
  for (const g of segs) {
    // split at the crossings with the line
    const cuts = [0];
    if (g.cx === undefined) {
      const t = (x - g.x0) / (g.x - g.x0);
      if (t > 0 && t < 1) cuts.push(t);
    } else {
      const a = g.x0 - 2 * g.cx + g.x, b = 2 * (g.cx - g.x0), d = g.x0 - x;
      const roots = Math.abs(a) < 1e-9 ? [-d / b] : [(-b - Math.sqrt(b * b - 4 * a * d)) / (2 * a), (-b + Math.sqrt(b * b - 4 * a * d)) / (2 * a)];
      cuts.push(...roots.filter((t) => t > 0 && t < 1).sort((p, q) => p - q));
    }
    cuts.push(1);
    const at = (t: number): [number, number] => (g.cx === undefined
      ? [g.x0 + (g.x - g.x0) * t, g.y0 + (g.y - g.y0) * t]
      : [(1 - t) ** 2 * g.x0 + 2 * t * (1 - t) * g.cx + t * t * g.x, (1 - t) ** 2 * g.y0 + 2 * t * (1 - t) * g.cy! + t * t * g.y]);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const t0 = cuts[i]!, t1 = cuts[i + 1]!;
      if (!inside(at((t0 + t1) / 2)[0])) { pen = false; continue; }
      const p = at(t0).map(Math.round), q = at(t1).map(Math.round);
      to(p[0]!, p[1]!);
      if (g.cx === undefined) out.push(1, q[0]!, q[1]!);
      else {
        // the control point of the part t0..t1 of a quadratic curve
        const u = (v0: number, vc: number, v1: number) => (1 - t0) * (1 - t1) * v0 + (t0 * (1 - t1) + t1 * (1 - t0)) * vc + t0 * t1 * v1;
        out.push(2, Math.round(u(g.x0, g.cx, g.x)), Math.round(u(g.y0, g.cy!, g.y)), q[0]!, q[1]!);
      }
    }
  }
  if (!line && out.length) out.push(1, out[1]!, out[2]!);
  return out;
}

/** The part of path `p` with an x at least `x` (`dir` 1) or at most `x` (`dir` -1). */
export function clipPath(p: DrawPath, dir: -1 | 1, x: number): DrawPath {
  return { ...p, path: subpaths(p.path).flatMap((c) => clipContour(c, dir, x, p.kind === 'line')) };
}

/** Path `p` moved by (`dx`, `dy`). */
export function movePath(p: DrawPath, dx: number, dy = 0): DrawPath {
  return { ...p, path: mapPath(p.path, (x, y) => [x + dx, y + dy]) };
}

/** Shape `s`, a pattern that repeats across at the width of its box, with the parts of its two neighbours that come
 *  within `reach` twips of it. The copies draw under the shape, and their cut edges go `lap` twips under it, so no line
 *  shows where they meet. */
export function tileSides(s: Shape, reach: number, lap = 40): Shape {
  const { xmin, xmax } = s.bounds, width = xmax - xmin;
  const side = (dir: -1 | 1): DrawPath[] => s.paths.flatMap((p) => {
    const path = subpaths(p.path).flatMap((c) => {
      const b = pathBox(c);
      if (dir < 0 ? b.xmax < xmax - reach : b.xmin > xmin + reach) return [];
      // the edge of the copy that meets the shape
      return mapPath(c, (x, y) => [x + dir * width - ((dir < 0 ? x >= xmax : x <= xmin) ? dir * lap : 0), y]);
    });
    return path.length ? [{ ...p, path }] : [];
  });
  return withBounds(s, [...side(-1), ...side(1), ...s.paths]);
}

/** A pattern of equal dots on a slanted grid: the centres of `dots` give the grid, and copies of one dot go to each
 *  place of the grid in `area` that has no dot. `reach` is the distance of two neighbours at most. */
export function fillGrid(dots: readonly PathData[], area: Rect, reach: number): PathData[] {
  const at = dots.map((c) => { const b = pathBox(c); return [(b.xmin + b.xmax) / 2, (b.ymin + b.ymax) / 2] as const; });
  // the steps of the grid: the mean step from a dot to its neighbour on the right, and to its neighbour below
  const mean = (test: (dx: number, dy: number) => boolean): [number, number] => {
    let n = 0, sx = 0, sy = 0;
    for (const [x, y] of at) for (const [x2, y2] of at) {
      const dx = x2 - x, dy = y2 - y;
      if (Math.hypot(dx, dy) > reach || !test(dx, dy)) continue;
      n++; sx += dx; sy += dy;
    }
    return [sx / n, sy / n];
  };
  const u = mean((dx, dy) => dx > 0 && Math.abs(dy) < dx / 2);
  const v = mean((dx, dy) => dy > 0 && dx >= 0 && dx < dy);
  const mid = at.reduce((a, b) => (Math.hypot(...b) < Math.hypot(...a) ? b : a));
  const one = dots[at.indexOf(mid)]!;
  const out: PathData[] = [];
  const near = Math.min(Math.hypot(...u), Math.hypot(...v)) / 2;
  const span = Math.ceil((area.xmax - area.xmin + area.ymax - area.ymin) / near);
  // a place takes the offset of the nearest dot, so that small errors of the grid do not add up
  const add = (x: number, y: number) => {
    if (x < area.xmin || x > area.xmax || y < area.ymin || y > area.ymax) return;
    if (at.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < near)) return;
    out.push(mapPath(one, (px, py) => [Math.round(px + x - mid[0]), Math.round(py + y - mid[1])]));
  };
  for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) add(mid[0] + i * u[0] + j * v[0], mid[1] + i * u[1] + j * v[1]);
  return out;
}
