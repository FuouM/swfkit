// The stroker of Flash Player: a line of a shape as the edges of its outline. It follows Flash Player (NPSWF
// 32.0.0.371). No DOM, no GPU.
// The stroker works in whole samples (FLASH_SAMPLES a px). For each edge of the path it makes two side edges, one pen
// half to each side, and it closes the gap to the edge before with a join. The right side runs forward and the left
// side back, so joins and caps close one outline. Flash Player fills this outline by the nonzero winding rule, and so
// does `edges` (scan.ts: the same edge builder and rows as a fill).
// Rules of the plugin that show on the picture:
// - The pen is T samples wide: the width under the matrix, rounded, at least 1 px. A side is floor(T / 2) from the
//   centre, along a normal with whole-sample parts.
// - A straight edge along the px grid that is longer than 3 px moves to the px middle (T of 1 or 3 px) or to the
//   nearest px edge (2 px). Only that edge moves, so its joins change too: a miter or bevel join is drawn only where
//   both edges still meet in one point. Else the join is an arc.
// - Pixel hinting: T rounds down to whole px, and every point of every edge (the control point of a curve too) moves
//   to the px middle (odd px) or to the px edge (even px).
// - An arc (round join, round cap) whose two ends are at most 4 samples apart is a straight line. Else it is one
//   quadratic curve for each 45 degrees. So a pen of 1 px has flat ends and bevel joins.
// - A curve is split in two while it is too bent (5 levels). Each side of a piece is one quadratic curve.
// Not as the plugin: its sine and arc tangent come from tables (here: Math).
// The pen `exact` is not the plugin's: a mod sets it for a sharper picture (Mod.pen). Its width is the width under the
// matrix as it is, not rounded. The points of the path, the sides and the joins stay in fractions of a sample, and
// only each point of the outline goes to its nearest sample. So the lines of a shape that scales get thinner or
// thicker one edge at a time, not all at once by a whole sample. The rules of the px grid (the move of a long line,
// pixel hinting) are those of the plugin's pen.
import type { Join, Cap, LineStyle, Matrix, PathData } from './format/doc';
import { fastLen, fixMul, rint } from './fixed';
import { EdgeScan, midControl } from './scan';

/** Samples in a px of Flash Player's rasteriser at high quality. */
export const FLASH_SAMPLES = 4;
/** One degree in the 16.16 fixed point of the plugin's angles. */
const DEG = 65536;

/** The fields of a LineStyle that shape a line. */
export interface StrokeShape { join: Join; miter: number; startCap: Cap; endCap: Cap; noClose: boolean; pixelHinting: boolean }

/** The pen of the lines: `flash` as Flash Player draws them (whole samples), `exact` in fractions of a sample. */
export type Pen = 'flash' | 'exact';

/** The pen width T in samples of a line `width` wide (local units) under `m` (local units to samples), as
 *  Flash Player has it: the vector (width, width) under the matrix with each part rounded, its length
 *  rounded, times 0xb505 / 65536 (1 / sqrt(2)) rounded. Pixel hinting rounds the width down to whole px. The pen
 *  `exact` keeps the fraction (pixel hinting too rounds it down to whole px). Both are at least 1 px. */
export function penWidth(width: number, hint: boolean, m: Matrix, pen: Pen): number {
  const t = pen === 'exact'
    ? Math.max(Math.hypot(width * (m.a + m.c), width * (m.b + m.d)) * Math.SQRT1_2, FLASH_SAMPLES)
    : Math.max(Math.floor((rint(Math.hypot(rint(width * (m.a + m.c)), rint(width * (m.b + m.d)))) * 0xb505 + 0x8000) / 65536), FLASH_SAMPLES);
  return hint ? t - (t % FLASH_SAMPLES) : t;
}

/** The width of line style `l` in local units for `penWidth`, under `m` (local units to device units, `px` device
 *  units a stage px): a line with a no-scale flag is `width` stage px wide at any scale of `m`. */
export function lineWidth(l: LineStyle, m: Matrix, px: number): number {
  const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
  return l.noHScale || l.noVScale ? (l.width / 20) * px / scale : l.width;
}

/** The length of a vector as a whole number. */
function len(dx: number, dy: number): number {
  return rint(Math.fround(Math.sqrt(Math.fround(dx * dx + dy * dy))));
}

/** The angle of a vector in 16.16 degrees, -180 to 180. The angle of the opposite vector is exactly 180 degrees away
 *  (a round cap is an arc of exactly 180 degrees). */
function angle(dy: number, dx: number): number {
  if (dx === 0) return dy >= 0 ? 90 * DEG : -90 * DEG;
  const a = Math.round((Math.atan(dy / dx) * 180 * DEG) / Math.PI);
  return dx > 0 ? a : dy < 0 ? a - 180 * DEG : a + 180 * DEG;
}

const cos16 = (a: number) => Math.round(Math.cos((a * Math.PI) / (180 * DEG)) * 65536);
const sin16 = (a: number) => Math.round(Math.sin((a * Math.PI) / (180 * DEG)) * 65536);

/**
 * Strokes paths into the edges of their outline, in samples, into `edges`. Clear `edges` to start a new outline.
 * One Stroker serves all lines of a renderer: it keeps no path.
 */
export class Stroker {
  readonly edges: EdgeScan;
  /** Pen width T and its half (floor; the pen `exact`: the half as it is). */
  private t = FLASH_SAMPLES;
  private half = FLASH_SAMPLES / 2;
  /** The pen is `exact`: the numbers keep their fractions until the edges of the outline. */
  private exact = false;
  private hint = false;
  private join: Join = 'round';
  /** The miter limit in samples: the tip is at most half of it from the joint. */
  private limit = 0;
  private startCap: Cap = 'round';
  private endCap: Cap = 'round';
  private noClose = false;
  /** The sub-path has a thick edge. */
  private has = false;
  /** The sub-path has an edge (a sub-path of edges without length is a dot). */
  private seen = false;
  private lastX = 0;
  private lastY = 0;
  /** The first edge: its start point and the starts of its left and right side. */
  private sx = 0; private sy = 0; private slx = 0; private sly = 0; private srx = 0; private sry = 0;
  /** The edge before: its end point and the ends of its left and right side. */
  private prevX = 0; private prevY = 0; private plx = 0; private ply = 0; private prx = 0; private pry = 0;
  /** For miter joins, a line along each side: x0, y0, x1, y1. The end of the sides of the edge before, the start of
   *  the sides of this edge, and the start of the sides of the first edge. */
  private tailL = new Float64Array(4);
  private tailR = new Float64Array(4);
  private headL = new Float64Array(4);
  private headR = new Float64Array(4);
  private firstL = new Float64Array(4);
  private firstR = new Float64Array(4);
  /** The result of `normal`, `offsetCtrl` and `curveAt`. */
  private vx = 0;
  private vy = 0;

  /** `version`: the SWF version of the movie (from 8 on, the edge builder also cuts a curve that is more than 256
   *  samples wide). */
  constructor(version: number) {
    this.edges = new EdgeScan(version > 7);
  }

  /**
   * Adds the outline of the line along `path` (local units) with a pen `t` samples wide (`penWidth`) under `m`
   * (local units to samples). `end` and `r`: the end path of a morph and the place between the two.
   */
  stroke(path: PathData, end: PathData | undefined, r: number, m: Matrix, t: number, s: StrokeShape, pen: Pen) {
    const exact = (this.exact = pen === 'exact');
    this.t = t;
    this.half = exact ? t / 2 : t >> 1;
    this.hint = s.pixelHinting;
    this.join = s.join;
    this.limit = s.miter * t;
    this.startCap = s.startCap;
    this.endCap = s.endCap;
    this.noClose = s.noClose;
    this.has = this.seen = false;
    const e = end && r ? end : undefined;
    // a morph: the points of the start and the end path go to whole samples, then blend in samples
    const R = Math.round(r * 65535);
    const mix = (p: number, q: number) => (!e ? p : exact ? p + (q - p) * r : p + Math.floor(((q - p) * R + 0x8000) / 65536));
    const X = (p: PathData, i: number) => (exact ? m.a * p[i]! + m.c * p[i + 1]! + m.tx : Math.floor(m.a * p[i]! + m.c * p[i + 1]! + m.tx + 0.5));
    const Y = (p: PathData, i: number) => (exact ? m.b * p[i]! + m.d * p[i + 1]! + m.ty : Math.floor(m.b * p[i]! + m.d * p[i + 1]! + m.ty + 0.5));
    /** The current point in samples, and in samples of each path (a morph can pair a line with a curve). */
    let x = 0, y = 0, ax = 0, ay = 0, bx = 0, by = 0;
    for (let k = 0, j = 0; k < path.length;) {
      const op = path[k]!, opE = e ? e[j]! : op;
      const ia = k + (op === 2 ? 3 : 1), ib = j + (opE === 2 ? 3 : 1);
      const a2x = X(path, ia), a2y = Y(path, ia), b2x = e ? X(e, ib) : a2x, b2y = e ? Y(e, ib) : a2y;
      const nx = mix(a2x, b2x), ny = mix(a2y, b2y);
      if (op === 0) {
        this.end();
      } else if (op === 1 && opE === 1) {
        this.add(x, y, this.mid(x, nx), this.mid(y, ny), nx, ny, true);
      } else {
        // the control point; a line that morphs into a curve has it in its middle (in samples, >> 1, `midControl`)
        const la = op !== 2 || (!!e && midControl(path, k)), lb = !e || opE !== 2 || midControl(e, j);
        const acx = la ? this.mid(ax, a2x) : X(path, k + 1), acy = la ? this.mid(ay, a2y) : Y(path, k + 1);
        const bcx = !e ? acx : lb ? this.mid(bx, b2x) : X(e, j + 1), bcy = !e ? acy : lb ? this.mid(by, b2y) : Y(e, j + 1);
        this.add(x, y, mix(acx, bcx), mix(acy, bcy), nx, ny, false);
      }
      x = nx; y = ny; ax = a2x; ay = a2y; bx = b2x; by = b2y;
      k += op === 2 ? 5 : 3;
      j += opE === 2 ? 5 : 3;
    }
    this.end();
  }

  /** The middle of a and b: in whole samples (rounded down), with the pen `exact` as it is. */
  private mid(a: number, b: number): number {
    return this.exact ? (a + b) / 2 : (a + b) >> 1;
  }

  /** A straight edge of the outline. The pen `exact` puts its ends on the nearest samples here. */
  private line(x0: number, y0: number, x1: number, y1: number) {
    if (this.exact) this.edges.line(rint(x0), rint(y0), rint(x1), rint(y1));
    else this.edges.line(x0, y0, x1, y1);
  }

  /** A curve edge of the outline. The pen `exact` puts its points on the nearest samples here. */
  private curve(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) {
    if (this.exact) this.edges.curve(rint(x0), rint(y0), rint(cx), rint(cy), rint(x1), rint(y1));
    else this.edges.curve(x0, y0, cx, cy, x1, y1);
  }

  /** A polyline of straight edges through the points (x, y pairs). */
  private poly(...p: number[]) {
    for (let i = 0; i + 3 < p.length; i += 2) this.line(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
  }

  /** Where pixel hinting puts a coordinate: the px middle for an odd px width, the px edge for an even one. */
  private snap(v: number): number {
    if (this.exact) v = rint(v);
    return (this.t >> 2) & 1 ? (v & ~3) + 2 : (v + 2) & ~3;
  }

  /** An edge of the path: moves it to the px grid by the rules of the pen, then makes it thick. */
  private add(x0: number, y0: number, cx: number, cy: number, x2: number, y2: number, line: boolean) {
    this.seen = true;
    this.lastX = x2;
    this.lastY = y2;
    if (x0 === x2 && y0 === y2 && x0 === cx && y0 === cy) return;
    if (this.hint) {
      x0 = this.snap(x0); y0 = this.snap(y0); cx = this.snap(cx); cy = this.snap(cy); x2 = this.snap(x2); y2 = this.snap(y2);
    } else if (line && !this.exact && (this.t === 4 || this.t === 8 || this.t === 12)) {
      // the control point of the line (its middle) stays, as in the plugin: a short line gets a slanted normal
      if (x0 === x2 && Math.abs(y0 - y2) > 12) x0 = x2 = this.t === 8 ? (x0 + 2) & ~3 : (x0 & ~3) + 2;
      else if (y0 === y2 && Math.abs(x0 - x2) > 12) y0 = y2 = this.t === 8 ? (y0 + 2) & ~3 : (y0 & ~3) + 2;
    }
    this.thick(x0, y0, cx, cy, x2, y2, line, 0);
  }

  /** The vector (x, y) made `n` long, each part a whole number, into vx, vy. */
  private normal(x: number, y: number, n: number) {
    const f = Math.fround(Math.sqrt(Math.fround(y * y + x * x)));
    if (f <= 0) { this.vx = x; this.vy = y; return; }
    if (this.exact) { this.vx = (n * x) / f; this.vy = (n * y) / f; return; }
    const k = Math.fround(n / f);
    this.vx = rint(Math.fround(k * x));
    this.vy = rint(Math.fround(k * y));
  }

  /** The control point of the side curve from (sx0, sy0) to (sx1, sy1) of a curve, into vx, vy: the longer
   *  leg of the curve, scaled by the ratio of the two chords, from its end of the side. */
  private offsetCtrl(x0: number, y0: number, cx: number, cy: number, x2: number, y2: number, sx0: number, sy0: number, sx1: number, sy1: number) {
    const ax = cx - x0, ay = cy - y0, bx = cx - x2, by = cy - y2;
    const nearA = fastLen(bx, by) < fastLen(ax, ay);
    if (this.exact) {
      const chord = Math.hypot(x0 - x2, y0 - y2), k = chord < 1 ? 1 : Math.hypot(sx0 - sx1, sy0 - sy1) / chord;
      if (nearA) { this.vx = sx0 + ax * k; this.vy = sy0 + ay * k; }
      else { this.vx = sx1 + bx * k; this.vy = sy1 + by * k; }
      return;
    }
    const chord = len(x0 - x2, y0 - y2);
    const ratio = chord < 1 ? 65536 : Math.round((len(sx0 - sx1, sy0 - sy1) * 65536) / chord);
    if (nearA) { this.vx = sx0 + fixMul(ax, ratio); this.vy = sy0 + fixMul(ay, ratio); }
    else { this.vx = sx1 + fixMul(bx, ratio); this.vy = sy1 + fixMul(by, ratio); }
  }

  /** The point of a curve at `t` (16.16), with the rounding of Flash Player's curve split, into vx, vy. */
  private curveAt(x0: number, y0: number, cx: number, cy: number, x2: number, y2: number, t: number) {
    if (this.exact) {
      const u = t / 65536, v = 1 - u;
      this.vx = v * v * x0 + 2 * u * v * cx + u * u * x2;
      this.vy = v * v * y0 + 2 * u * v * cy + u * u * y2;
      return;
    }
    const ax = fixMul(cx - x0, t) + x0, ay = fixMul(cy - y0, t) + y0;
    const bx = fixMul(x2 - cx, t) + cx, by = fixMul(y2 - cy, t) + cy;
    this.vx = fixMul(bx - ax, t) + ax;
    this.vy = fixMul(by - ay, t) + ay;
  }

  /** A thick edge: the area between its two sides, and the join to the edge before. */
  private thick(x0: number, y0: number, cx: number, cy: number, x2: number, y2: number, line: boolean, depth: number) {
    if (!line && depth < 5) {
      // too bent: the control point is far from the chord, compared with the chord
      const d = fastLen(cx - this.mid(x0, x2), cy - this.mid(y0, y2));
      if (d > 6 && fastLen(x0 - x2, y0 - y2) < d * 2) {
        const ax = this.mid(cx, x0), ay = this.mid(cy, y0), bx = this.mid(cx, x2), by = this.mid(cy, y2);
        const mx = this.mid(ax, bx), my = this.mid(ay, by);
        this.thick(x0, y0, ax, ay, mx, my, false, depth + 1);
        this.thick(mx, my, bx, by, x2, y2, false, depth + 1);
        return;
      }
    }
    const h = this.half;
    let nx = cy - y0, ny = x0 - cx;
    if (!nx && !ny) { nx = y2 - y0; ny = x0 - x2; }
    this.normal(nx, ny, h);
    const n0x = this.vx, n0y = this.vy;
    let n1x = n0x, n1y = n0y;
    if (!line) {
      nx = y2 - cy; ny = cx - x2;
      if (!nx && !ny) { nx = y2 - y0; ny = x0 - x2; }
      this.normal(nx, ny, h);
      n1x = this.vx; n1y = this.vy;
    }
    const l0x = x0 + n0x, l0y = y0 + n0y, l1x = x2 + n1x, l1y = y2 + n1y;
    const r0x = x0 - n0x, r0y = y0 - n0y, r1x = x2 - n1x, r1y = y2 - n1y;
    const miter = this.join === 'miter';
    let lcx = 0, lcy = 0, rcx = 0, rcy = 0;
    if (line) {
      this.line(l1x, l1y, l0x, l0y);
      this.line(r0x, r0y, r1x, r1y);
      if (miter) { set4(this.headL, l0x, l0y, l1x, l1y); set4(this.headR, r0x, r0y, r1x, r1y); }
    } else {
      this.offsetCtrl(x0, y0, cx, cy, x2, y2, l0x, l0y, l1x, l1y);
      lcx = this.vx; lcy = this.vy;
      this.offsetCtrl(x0, y0, cx, cy, x2, y2, r0x, r0y, r1x, r1y);
      rcx = this.vx; rcy = this.vy;
      this.curve(l1x, l1y, lcx, lcy, l0x, l0y);
      this.curve(r0x, r0y, rcx, rcy, r1x, r1y);
      if (miter) {
        // the miter takes the line through the first sixteenth of a side curve
        this.curveAt(l0x, l0y, lcx, lcy, l1x, l1y, 0x1000);
        set4(this.headL, l0x, l0y, this.vx, this.vy);
        this.curveAt(r0x, r0y, rcx, rcy, r1x, r1y, 0x1000);
        set4(this.headR, r0x, r0y, this.vx, this.vy);
      }
    }
    if (!this.has) {
      this.has = true;
      this.sx = x0; this.sy = y0; this.slx = l0x; this.sly = l0y; this.srx = r0x; this.sry = r0y;
      if (miter) { this.firstL.set(this.headL); this.firstR.set(this.headR); }
    } else this.joinTo(x0, y0, l0x, l0y, r0x, r0y, this.headL, this.headR);
    this.prevX = x2; this.prevY = y2; this.plx = l1x; this.ply = l1y; this.prx = r1x; this.pry = r1y;
    if (!miter) return;
    if (line) { set4(this.tailL, l0x, l0y, l1x, l1y); set4(this.tailR, r0x, r0y, r1x, r1y); return; }
    // and through the last sixteenth
    this.curveAt(l0x, l0y, lcx, lcy, l1x, l1y, 0xf000);
    set4(this.tailL, this.vx, this.vy, l1x, l1y);
    this.curveAt(r0x, r0y, rcx, rcy, r1x, r1y, 0xf000);
    set4(this.tailR, this.vx, this.vy, r1x, r1y);
  }

  /** The join from the edge before to an edge that starts at (x0, y0) with its sides at (l0x, l0y) and (r0x, r0y).
   *  A miter or a bevel only when the two edges meet in one point (an edge that moved to the px grid does not).
   *  Else an arc about the end of the edge before, on both sides (the inner one comes out as a line). The left side
   *  goes from this edge back to the edge before, the right side forward. */
  private joinTo(x0: number, y0: number, l0x: number, l0y: number, r0x: number, r0y: number, headL: Float64Array, headR: Float64Array) {
    const cx = this.prevX, cy = this.prevY, same = x0 === cx && y0 === cy;
    if (same && this.join === 'miter') {
      this.miterSide(this.tailL, headL, true);
      this.miterSide(this.tailR, headR, false);
      return;
    }
    if (same && this.join === 'bevel') {
      this.line(l0x, l0y, this.plx, this.ply);
      this.line(this.prx, this.pry, r0x, r0y);
      return;
    }
    this.arc(l0x, l0y, this.plx, this.ply, cx, cy);
    this.arc(this.prx, this.pry, r0x, r0y, cx, cy);
  }

  /** One side of a miter join. `a`: a line along the side of the edge before, to its end. `b`: a line
   *  along the side of this edge, from its start. The tip is where the two lines cross, when that is past the end of
   *  `a` and before the start of `b` (the outer side). A tip further than half the limit from the joint is cut off
   *  there, square to the line from the joint to the tip. Else the side is a line (a bevel). The edges go from the
   *  end of `a` to the start of `b`, or back (`back`). */
  private miterSide(a: Float64Array, b: Float64Array, back: boolean) {
    const a0x = a[0]!, a0y = a[1]!, a1x = a[2]!, a1y = a[3]!, b0x = b[0]!, b0y = b[1]!;
    const dax = a1x - a0x, day = a1y - a0y, dbx = b[2]! - b0x, dby = b[3]! - b0y;
    const cross = dby * dax - day * dbx, ex = a0x - b0x, ey = a0y - b0y;
    let p = [a1x, a1y, b0x, b0y];
    if (cross !== 0) {
      const t = (ey * dbx - ex * dby) / cross;
      if (t > 1 && (ey * dax - ex * day) / cross < 0) {
        const tx = this.whole(t * dax) + a0x, ty = this.whole(t * day) + a0y;
        const vx = this.prevX - tx, vy = this.prevY - ty, far = Math.sqrt(vx * vx + vy * vy) * 2;
        if (this.limit >= far) p = [a1x, a1y, tx, ty, b0x, b0y];
        else {
          // the cut: a line through (qx, qy) along (ux, uy), crossed with both sides
          const f = 1 - this.limit / far, qx = f * vx + tx, qy = f * vy + ty, ux = -vy, uy = vx;
          const da = uy * dax - ux * day, db = uy * dbx - ux * dby;
          if (da !== 0 && db !== 0) {
            const sa = ((a0y - qy) * ux - (a0x - qx) * uy) / da, sb = ((b0y - qy) * ux - (b0x - qx) * uy) / db;
            p = [a1x, a1y, this.whole(sa * dax) + a0x, this.whole(sa * day) + a0y, this.whole(sb * dbx) + b0x, this.whole(sb * dby) + b0y, b0x, b0y];
          }
        }
      }
    }
    if (back) for (let i = 0, j = p.length - 2; i < j; i += 2, j -= 2) [p[i], p[i + 1], p[j], p[j + 1]] = [p[j]!, p[j + 1]!, p[i]!, p[i + 1]!];
    this.poly(...p);
  }

  /** The arc about (cx, cy) from (ax, ay) to (bx, by) Ends at most 4 samples apart, or an arc of more
   *  than 180 degrees or of at most 1 degree: a straight line. Else one quadratic curve for each 45 degrees, with its
   *  control point on a circle of a whole number of samples. */
  private arc(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
    if (fastLen(ax - bx, ay - by) > 4) {
      let a1 = angle(ay - cy, ax - cx);
      const a2 = angle(by - cy, bx - cx);
      if (a1 < a2) a1 += (Math.floor((a2 - a1 - 1) / (360 * DEG)) + 1) * 360 * DEG;
      const sweep = a1 - a2;
      if (sweep > DEG && sweep <= 180 * DEG) {
        const n = Math.max(1, Math.trunc((sweep + 44 * DEG) / (45 * DEG)));
        const step = -Math.trunc(sweep / n), hs = step >> 1;
        const rad = this.exact ? this.half / Math.cos((hs * Math.PI) / (180 * DEG)) : Math.round((this.half * 65536) / cos16(hs));
        // a point on the circle of the control points at angle a
        const onX = (a: number) => (this.exact ? Math.cos((a * Math.PI) / (180 * DEG)) * rad : fixMul(cos16(a), rad)) + cx;
        const onY = (a: number) => (this.exact ? Math.sin((a * Math.PI) / (180 * DEG)) * rad : fixMul(sin16(a), rad)) + cy;
        let th = a1 + hs;
        let fx = ax, fy = ay, kx = onX(th), ky = onY(th);
        for (let i = 0; i < n; i++) {
          th += step;
          let tx = bx, ty = by, qx = 0, qy = 0;
          if (i < n - 1) {
            qx = onX(th); qy = onY(th);
            tx = this.mid(kx, qx); ty = this.mid(ky, qy);
          }
          this.curve(fx, fy, kx, ky, tx, ty);
          fx = tx; fy = ty; kx = qx; ky = qy;
        }
        return;
      }
    }
    this.line(ax, ay, bx, by);
  }

  /** A number of samples: whole (rounded), with the pen `exact` as it is. */
  private whole(v: number): number {
    return this.exact ? v : rint(v);
  }

  /** A square cap from the side end (ax, ay) to (bx, by): half their distance out. */
  private square(ax: number, ay: number, bx: number, by: number) {
    const dx = this.exact ? (bx - ax) / 2 : Math.trunc((bx - ax) / 2), dy = this.exact ? (by - ay) / 2 : Math.trunc((by - ay) / 2);
    this.poly(ax, ay, ax - dy, ay + dx, bx - dy, by + dx, bx, by);
  }

  /** The end of a sub-path: the join of a closed sub-path, or the two caps. A cap goes from the end of
   *  the right side to the end of the left side, and from the start of the left side to the start of the right. */
  private end() {
    if (this.has) {
      if (!this.noClose && this.sx === this.prevX && this.sy === this.prevY) {
        this.joinTo(this.sx, this.sy, this.slx, this.sly, this.srx, this.sry, this.firstL, this.firstR);
      } else {
        this.cap(this.endCap, this.prx, this.pry, this.plx, this.ply, this.prevX, this.prevY);
        this.cap(this.startCap, this.slx, this.sly, this.srx, this.sry, this.sx, this.sy);
      }
    } else if (this.seen) this.dot(this.lastX, this.lastY);
    this.has = this.seen = false;
  }

  /** A cap about (cx, cy) from (ax, ay) to (bx, by). */
  private cap(c: Cap, ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
    if (c === 'round') this.arc(ax, ay, bx, by, cx, cy);
    else if (c === 'square') this.square(ax, ay, bx, by);
    else this.line(ax, ay, bx, by);
  }

  /** A sub-path without length: with round caps a disc of the pen width, with square caps a box. Follows the rule of Flash Player for a dot, not checked against its frames. */
  private dot(x: number, y: number) {
    const h = this.half;
    let px = x, top = y - h, bottom = y + this.t - h;
    if (this.hint) { px = this.snap(px); top = this.snap(top); bottom = this.snap(bottom); }
    const round = this.startCap === 'round' || this.endCap === 'round';
    if (this.startCap === 'square' && this.endCap === 'square') {
      const r = px - h + this.t - h;
      this.poly(px - h, top, r, top, r, bottom, px - h, bottom, px - h, top);
    } else if (round) {
      if (this.startCap === 'round') this.arc(px, top, px, bottom, x, y);
      else this.line(px, top, px, bottom);
      if (this.endCap === 'round') this.arc(px, bottom, px, top, x, y);
      else this.line(px, bottom, px, top);
    }
  }
}

function set4(a: Float64Array, x0: number, y0: number, x1: number, y1: number) {
  a[0] = x0; a[1] = y0; a[2] = x1; a[3] = y1;
}
