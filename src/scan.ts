// The samples of a fill as the anti-aliased rasteriser of Flash Player covers them, on the CPU. docs/RENDERING.md has the rules:
// - The points of the path go to whole samples (round half up). The edge builder keeps a straight
//   edge of the path as it is (it cuts one only when it is more than 0x8000 samples long). It cuts a curve at its top
//   or bottom when its control point is more than 2 samples outside its ends, then in half while it is more than
//   256 samples high (or wide, from SWF 8), moves its control point between its ends in y, and makes it a straight
//   edge when the control point is less than 2 samples (fastLen) from the middle of its chord.
// - Each sample row r takes the x of each edge that spans it (y0 <= r < y1). The rasteriser of Flash Player works in
//   floats here: a straight edge has x = rint((r - y0) * slope + x0),
//   slope = dx / dy in float32. A curve steps in 2 * (y1 - y0) float32 forward differences of 1 / n while its y is
//   below the row; its x then rounds to the column. rint rounds a half to even.
// - A fill covers the samples from one column to the next, by the even-odd rule. A line (stroker.ts) is the
//   outline of its pen: its right side runs forward and its left side back, and the samples inside
//   the outline count by the nonzero winding rule.
// The result is a list of rectangles of samples (rows that repeat are one rectangle).
// wasm/scan.ts is the same scanner in AssemblyScript, about twice as fast, with the same bits as a result. It runs when
// the runtime has WebAssembly SIMD and allows it (scankernel.ts), else the code here does. A change of a rule goes into
// both files (`bun run build:wasm`); test/scanwasm.test.ts compares them.
import type { PathData } from './format/doc';
import { fastLen, fixMul, rintSmall } from './fixed';
import { kernelEdges, kernelFill } from './scankernel';

const f = Math.fround;

/** The covered samples of a fill: rectangles (x0, y0, x1, y1, 4 numbers each) in samples, and their box. Only the
 *  rows `lo` to `hi` - 1 are in it: -Infinity and Infinity when no covered row was left out (`EdgeScan.clear`). */
export interface ScanFill { rects: Float32Array; box: [number, number, number, number]; lo: number; hi: number }

/** The crossings of the edges: for each edge its first row and its count of rows, and for each of its rows in order
 *  (column + HALF) * 2 + direction (1 down, 0 up), in growing arrays. The value holds a column from -HALF up to HALF
 *  (2^23 samples). */
class Crossings {
  tops = new Int32Array(256);
  counts = new Int32Array(256);
  edges = 0;
  vals = new Int32Array(1024);
  n = 0;
  /** The rows to find (lo to hi - 1), and true when an edge had rows outside them. */
  lo = -Infinity;
  hi = Infinity;
  cut = false;
  /** Starts a new set of edges that finds the rows `lo` to `hi` - 1. */
  clear(lo: number, hi: number) {
    this.n = 0;
    this.edges = 0;
    this.lo = lo;
    this.hi = hi;
    this.cut = false;
  }
  /** Starts an edge of `k` rows from row `top`; returns the index of its first value. */
  edge(top: number, k: number): number {
    if (this.edges === this.tops.length) {
      const t = new Int32Array(this.edges * 2), c = new Int32Array(this.edges * 2);
      t.set(this.tops);
      c.set(this.counts);
      this.tops = t;
      this.counts = c;
    }
    this.tops[this.edges] = top;
    this.counts[this.edges++] = k;
    const n = this.n, need = n + k;
    if (need > this.vals.length) {
      let cap = this.vals.length * 2;
      while (cap < need) cap *= 2;
      const v = new Int32Array(cap);
      v.set(this.vals.subarray(0, n));
      this.vals = v;
    }
    this.n = need;
    return n;
  }
}

/** The crossings of the scan in hand; its buffers stay from call to call. */
const crossings = new Crossings();

const HALF = 1 << 23;

/** The columns of a straight edge (y0 < y1) for its rows in the window of `c`. */
function lineRows(c: Crossings, x0: number, y0: number, x1: number, y1: number, down: number) {
  const a = Math.max(y0, c.lo), b = Math.min(y1, c.hi);
  if (a !== y0 || b !== y1) c.cut = true;
  if (a >= b) return;
  const slope = f(f(x1 - x0) / f(y1 - y0)), h = HALF * 2 + down;
  let o = c.edge(a, b - a);
  const vals = c.vals;
  if (a === y0) vals[o++] = x0 * 2 + h;
  for (let r = Math.max(a, y0 + 1); r < b; r++, o++) vals[o] = rintSmall(f(f(f(r - y0) * slope) + x0)) * 2 + h;
}

/** A straight edge from (x0, y0) to (x1, y1). */
function line(c: Crossings, x0: number, y0: number, x1: number, y1: number) {
  if (y1 > y0) lineRows(c, x0, y0, x1, y1, 1);
  else if (y1 < y0) lineRows(c, x1, y1, x0, y0, 0);
}

/** The columns of a curve edge (y0 < y1, control y between them) for its rows in the window of `c`. The steps of the
 *  rows above the window run, as they move the curve on. */
function curveRows(c: Crossings, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, down: number) {
  const a = Math.max(y0, c.lo), b = Math.min(y1, c.hi);
  if (a !== y0 || b !== y1) c.cut = true;
  if (a >= b) return;
  let n = (y1 - y0) * 2;
  const R = f(1 / n);
  let dx = f(f((cx - x0) * 2) * R), dy = f(f((cy - y0) * 2) * R);
  const ddx = f(f(f((x1 - 2 * cx + x0) * 2) * R) * R), ddy = f(f(f((y1 - 2 * cy + y0) * 2) * R) * R);
  let x = f(x0), y = f(y0);
  const h = HALF * 2 + down;
  let o = c.edge(a, b - a);
  const vals = c.vals;
  if (a === y0) vals[o++] = x0 * 2 + h;
  for (let r = y0 + 1; r < b; r++) {
    for (; y < r && n >= 0; n--) {
      y = f(y + dy);
      x = f(x + dx);
      dy = f(dy + ddy);
      dx = f(dx + ddx);
    }
    if (r >= a) vals[o++] = rintSmall(x) * 2 + h;
  }
}

/** One part of a curve (whole samples) after the cut at its top or bottom: halves, then an edge. */
function curvePart(c: Crossings, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, wide: boolean, depth: number) {
  if (depth < 16 && (Math.abs(y1 - y0) > 256 || (wide && Math.abs(x1 - x0) > 256))) {
    const ax = (cx + x0) >> 1, ay = (cy + y0) >> 1, bx = (cx + x1) >> 1, by = (cy + y1) >> 1;
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
    curvePart(c, x0, y0, ax, ay, mx, my, wide, depth + 1);
    curvePart(c, mx, my, bx, by, x1, y1, wide, depth + 1);
    return;
  }
  if (y0 === y1) return;
  const down = y1 > y0 ? 1 : 0;
  if (!down) [x0, y0, x1, y1] = [x1, y1, x0, y0];
  cy = Math.min(y1, Math.max(y0, cy));
  if (fastLen(((x0 + x1) >> 1) - cx, ((y0 + y1) >> 1) - cy) < 2) lineRows(c, x0, y0, x1, y1, down);
  else curveRows(c, x0, y0, cx, cy, x1, y1, down);
}

/** A curve of the path in whole samples, cut at its top or bottom when its control point is more than 2 samples
 *  outside its ends. */
function curve(c: Crossings, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, wide: boolean) {
  if (Math.min(y0, y1) - cy > 2 || cy - Math.max(y0, y1) > 2) {
    const t = Math.round(((y0 - cy) * 65536) / (y0 - 2 * cy + y1));
    const ax = fixMul(cx - x0, t) + x0, ay = fixMul(cy - y0, t) + y0, bx = fixMul(x1 - cx, t) + cx, by = fixMul(y1 - cy, t) + cy;
    const mx = fixMul(bx - ax, t) + ax, my = fixMul(by - ay, t) + ay;
    curvePart(c, x0, y0, ax, ay, mx, my, wide, 1);
    curvePart(c, mx, my, bx, by, x1, y1, wide, 1);
    return;
  }
  curvePart(c, x0, y0, cx, cy, x1, y1, wide, 0);
}

/** Edges in whole samples and the samples they cover, as the rasteriser of the plugin covers them. */
export class EdgeScan {
  /** The edges since `clear`: 1, x0, y0, x1, y1 (straight) or 2, x0, y0, cx, cy, x1, y1 (a curve). */
  private ops = new Float64Array(512);
  private n = 0;
  private lo = -Infinity;
  private hi = Infinity;
  /** `wide`: SWF version 8 and up (the edge builder also cuts a curve that is more than 256 samples wide). `ox` is
   *  added to every x of the edges and taken off the result: the plugin rounds the x of a row a half to the even
   *  column of the frame, so an edge in local samples needs the parity of its translation (0 or 1). */
  constructor(readonly wide: boolean, private readonly ox = 0) {}
  /** Starts a new set of edges that finds the rows `lo` to `hi` - 1 only (the rows of the target). */
  clear(lo = -Infinity, hi = Infinity) {
    this.n = 0;
    this.lo = lo;
    this.hi = hi;
  }
  /** Room for one more edge; returns the index of its first number. */
  private next(size: number): number {
    const n = this.n;
    if (n + size > this.ops.length) {
      const o = new Float64Array(this.ops.length * 2);
      o.set(this.ops);
      this.ops = o;
    }
    this.n = n + size;
    return n;
  }
  /** A straight edge from (x0, y0) to (x1, y1). */
  line(x0: number, y0: number, x1: number, y1: number) {
    const i = this.next(5), o = this.ops;
    o[i] = 1; o[i + 1] = x0; o[i + 2] = y0; o[i + 3] = x1; o[i + 4] = y1;
  }
  /** A curve edge from (x0, y0) by (cx, cy) to (x1, y1), through the edge builder. */
  curve(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) {
    const i = this.next(7), o = this.ops;
    o[i] = 2; o[i + 1] = x0; o[i + 2] = y0; o[i + 3] = cx; o[i + 4] = cy; o[i + 5] = x1; o[i + 6] = y1;
  }
  /** The covered samples: by the nonzero winding rule, else by the even-odd rule. */
  fill(nonzero: boolean): ScanFill {
    return kernelEdges(this.ops, this.n, nonzero, this.wide, this.ox, this.lo, this.hi) ?? this.fillJs(nonzero);
  }
  /** `fill` without WebAssembly. */
  fillJs(nonzero: boolean): ScanFill {
    const c = crossings, o = this.ops, ox = this.ox;
    c.clear(this.lo, this.hi);
    for (let i = 0; i < this.n;) {
      if (o[i] === 1) {
        line(c, o[i + 1]! + ox, o[i + 2]!, o[i + 3]! + ox, o[i + 4]!);
        i += 5;
      } else {
        curve(c, o[i + 1]! + ox, o[i + 2]!, o[i + 3]! + ox, o[i + 4]!, o[i + 5]! + ox, o[i + 6]!, this.wide);
        i += 7;
      }
    }
    return spans(c, nonzero, ox);
  }
}

/** True when the curve op at `i` of `p` has its control exactly in the middle of its ends: the importer writes a line
 *  that a morph pairs with a curve so. The plugin keeps such an edge a line, with its control in the middle of its ends
 *  in samples ((p0 + p2) >> 1). */
export function midControl(p: PathData, i: number): boolean {
  return p[i] === 2 && p[i + 1]! * 2 === p[i - 2]! + p[i + 3]! && p[i + 2]! * 2 === p[i - 1]! + p[i + 4]!;
}

/**
 * The samples that fill `path` (twips; with morph end `end` blended by `ratio`) covers under the linear matrix
 * a, b, c, d (twips to samples, no translation). A translation in whole samples moves the result unchanged when its
 * x has the parity `odd` (0 or 1): the plugin rounds a half to the even column of the frame. `wide`: SWF version 8
 * and up (the edge builder also cuts a curve that is more than 256 samples wide). Only rows `lo` to `hi` - 1 are found.
 */
export function scanFill(path: PathData, end: PathData | undefined, ratio: number, a: number, b: number, c: number, d: number, wide: boolean, odd: number, lo = -Infinity, hi = Infinity): ScanFill {
  return kernelFill(path, end, ratio, a, b, c, d, wide, odd, lo, hi) ?? scanFillJs(path, end, ratio, a, b, c, d, wide, odd, lo, hi);
}

/** `scanFill` without WebAssembly. */
export function scanFillJs(path: PathData, end: PathData | undefined, ratio: number, a: number, b: number, c: number, d: number, wide: boolean, odd: number, lo = -Infinity, hi = Infinity): ScanFill {
  const cr = crossings;
  cr.clear(lo, hi);
  const e = end && ratio ? end : undefined;
  // a morph: Flash Player takes the points of the start and the end edges to whole samples, then blends them in samples
  // p + (((q - p) * ratio + 0x8000) >> 16)
  const R = Math.round(ratio * 65535);
  const T = (k: number, p: PathData) => Math.floor(a * p[k]! + c * p[k + 1]! + 0.5), U = (k: number, p: PathData) => Math.floor(b * p[k]! + d * p[k + 1]! + 0.5);
  const mix = (p: number, q: number) => p + Math.floor(((q - p) * R + 0x8000) / 65536);
  const X = (k: number) => (e ? mix(T(k, path), T(k, e)) : T(k, path)), Y = (k: number) => (e ? mix(U(k, path), U(k, e)) : U(k, path));
  let x = 0, y = 0;
  for (let k = 0; k < path.length;) {
    const op = path[k];
    if (op === 0) { x = X(k + 1); y = Y(k + 1); k += 3; continue; }
    if (op === 1) {
      const nx = X(k + 1), ny = Y(k + 1);
      line(cr, x + odd, y, nx + odd, ny);
      x = nx; y = ny; k += 3;
      continue;
    }
    const nx = X(k + 3), ny = Y(k + 3);
    // a morph: the control of each path in samples, then blended
    const ctl = (p: PathData, t: (k: number, p: PathData) => number) => (midControl(p, k) ? (t(k - 2, p) + t(k + 3, p)) >> 1 : t(k + 1, p));
    const cx = e ? mix(ctl(path, T), ctl(e, T)) : X(k + 1), cy = e ? mix(ctl(path, U), ctl(e, U)) : Y(k + 1);
    curve(cr, x + odd, y, cx + odd, cy, nx + odd, ny, wide);
    x = nx; y = ny; k += 5;
  }
  return spans(cr, false, odd);
}

/** Growing buffers of `spans`, kept between calls: the edges by first row, the next and the end value of each edge, the
 *  active edges and their values of the row (in column order), the spans of the row before and of this row (a, b with
 *  HALF, first row: 3 numbers each), and the rectangles. */
let startsBuf = new Int32Array(1024);
let byTopBuf = new Int32Array(256), nextBuf = new Int32Array(256), endBuf = new Int32Array(256);
let actBuf = new Int32Array(256), rowBuf = new Int32Array(256);
let prevBuf = new Int32Array(768), curBuf = new Int32Array(768);
let outBuf = new Float32Array(4096);

/** Rectangles between the crossings of each row (nonzero winding or even-odd), rows that repeat joined. The edges that
 *  span a row stay in the column order of the row before: each row moves them on and an insertion sort fixes the few
 *  that cross. The spans of a row are in column order, so a merge with the spans of the row before finds the
 *  rectangles that go on. */
function spans(cr: Crossings, nonzero: boolean, ox: number): ScanFill {
  const ne = cr.edges, tops = cr.tops, counts = cr.counts, vals = cr.vals;
  let r0 = 0, r1 = -1;
  if (ne) { r0 = tops[0]!; r1 = r0 + counts[0]! - 1; }
  for (let e = 1; e < ne; e++) {
    const t = tops[e]!, b = t + counts[e]! - 1;
    if (t < r0) r0 = t;
    if (b > r1) r1 = b;
  }
  const nr = r1 - r0 + 1;
  if (startsBuf.length < nr + 1) startsBuf = new Int32Array(Math.max(nr + 1, startsBuf.length * 2));
  if (byTopBuf.length < ne) {
    const cap = Math.max(ne, byTopBuf.length * 2);
    byTopBuf = new Int32Array(cap); nextBuf = new Int32Array(cap); endBuf = new Int32Array(cap);
    actBuf = new Int32Array(cap); rowBuf = new Int32Array(cap);
  }
  // the buffers in locals: the loops below read them often
  const starts = startsBuf, byTop = byTopBuf, next = nextBuf, ends = endBuf, act = actBuf, rv = rowBuf;
  let prev = prevBuf, cur = curBuf, out = outBuf;
  // the edges with rows in order of their first row (a counting sort), and the values of each edge
  starts.fill(0, 0, nr + 1);
  for (let e = 0; e < ne; e++) if (counts[e]) starts[tops[e]! - r0 + 1]!++;
  for (let r = 1; r <= nr; r++) starts[r]! += starts[r - 1]!;
  let m = 0;
  for (let e = 0, i = 0; e < ne; e++) {
    const k = counts[e]!;
    next[e] = i; ends[e] = i + k; i += k;
    if (k) { byTop[starts[tops[e]! - r0]!++] = e; m++; }
  }

  const off = HALF + ox;
  let nt = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let np = 0, prevRow = NaN, na = 0, nx = 0;
  // one step past the last row closes the spans that are still open
  for (let r = 0; r <= nr; r++) {
    if (r < nr) {
      while (nx < m && tops[byTop[nx]!]! - r0 === r) act[na++] = byTop[nx++]!;
      // the value of each edge at the row, in column order (then direction): edges that ended leave
      let w = 0;
      for (let k = 0; k < na; k++) {
        const e = act[k]!, p = next[e]!;
        if (p === ends[e]) continue;
        next[e] = p + 1;
        const v = vals[p]!;
        let q = w - 1;
        while (q >= 0 && rv[q]! > v) { rv[q + 1] = rv[q]!; act[q + 1] = act[q]!; q--; }
        rv[q + 1] = v; act[q + 1] = e;
        w++;
      }
      na = w;
      if (!na) {
        // no edge spans the row: on to the first row of the next edge
        r = nx < m ? tops[byTop[nx]!]! - r0 - 1 : nr - 1;
        continue;
      }
    }
    const j = r < nr ? na : 0;
    const row = r0 + r;
    // the spans of the row (a and b hold HALF: both are in 0..2 * HALF)
    const room = ((j >> 1) + 1) * 3;
    if (cur.length < room) cur = new Int32Array(room * 2);
    let nc = 0;
    if (nonzero) {
      let w = 0, from = 0;
      for (let k = 0; k < j; k++) {
        const v = rv[k]!, col = v >> 1;
        if (!w) from = col;
        w += v & 1 ? 1 : -1;
        if (!w && from !== col) { cur[nc] = from; cur[nc + 1] = col; cur[nc + 2] = row; nc += 3; }
      }
    } else {
      for (let k = 0; k + 1 < j; k += 2) {
        const a = rv[k]! >> 1, b = rv[k + 1]! >> 1;
        if (a !== b) { cur[nc] = a; cur[nc + 1] = b; cur[nc + 2] = row; nc += 3; }
      }
    }
    // merge with the spans of the row before: a span that goes on keeps its top, the others stop
    const end = prevRow + 1, on = row === end;
    if (out.length < nt + (np / 3) * 4) {
      const o = new Float32Array(Math.max(out.length * 2, nt + (np / 3) * 4));
      o.set(out.subarray(0, nt));
      out = o;
    }
    for (let p = 0, q = 0; p < np; p += 3) {
      const pa = prev[p]!, pb = prev[p + 1]!;
      if (on) {
        while (q < nc && (cur[q]! < pa || (cur[q] === pa && cur[q + 1]! < pb))) q += 3;
        if (q < nc && cur[q] === pa && cur[q + 1] === pb) { cur[q + 2] = prev[p + 2]!; q += 3; continue; }
      }
      const top = prev[p + 2]!, a = pa - off, b = pb - off;
      out[nt] = a; out[nt + 1] = top; out[nt + 2] = b; out[nt + 3] = end;
      nt += 4;
      if (a < x0) x0 = a;
      if (b > x1) x1 = b;
      if (top < y0) y0 = top;
      if (end > y1) y1 = end;
    }
    const t = prev; prev = cur; cur = t;
    np = nc;
    prevRow = row;
  }
  prevBuf = prev; curBuf = cur; outBuf = out;
  return { rects: out.slice(0, nt), box: [x0, y0, x1, y1], lo: cr.cut ? cr.lo : -Infinity, hi: cr.cut ? cr.hi : Infinity };
}
