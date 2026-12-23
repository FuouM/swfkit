// The fill scanner of src/scan.ts in AssemblyScript. src/scan.ts is the reference: it has the rules, and each function
// here has the name of the one it follows. Both give the same bits (test/scanwasm.test.ts), so each float32 rounding
// (`Math.fround` there) stands at the same place here. `bun run build:wasm` compiles this file into src/scanwasm.ts.
//
// The buffers are raw memory that only grows (the runtime `stub` never frees: a buffer that doubles leaves its old
// halves behind, so the memory stays under about twice its largest use).

/** A JS `v | 0` of a whole number (a plain cast would saturate, not wrap). */
// @ts-ignore: decorator
@inline function int(v: f64): i32 { return i32(i64(v)); }

/** `(a + b) >> 1` of whole numbers. */
// @ts-ignore: decorator
@inline function mid(a: f64, b: f64): f64 { return f64(int(a + b) >> 1); }

// @ts-ignore: decorator
@inline function fixMul(a: f64, b: f64): f64 { return Math.floor((a * b + 32768.0) / 65536.0); }

// @ts-ignore: decorator
@inline function fastLen(dx: f64, dy: f64): f64 {
  dx = abs(dx); dy = abs(dy);
  return dy - f64(int(min(dx, dy)) >> 1) + dx;
}

const HALF: i32 = 1 << 23;

/** A buffer of `size` bytes in place of `p`, with the first `keep` bytes of it. */
function grown(p: usize, keep: usize, size: usize): usize {
  const q = heap.alloc(size);
  if (keep) memory.copy(q, p, keep);
  return q;
}

// ---- the numbers that the caller writes: a path, then its morph end (f64 each)
let input: usize = 0, inputCap: i32 = 0;

/** Room for `n` numbers. The caller writes them at the address. */
export function reserve(n: i32): usize {
  if (n > inputCap) {
    inputCap = max(n, max(inputCap * 2, 1024));
    input = grown(0, 0, <usize>inputCap << 3);
  }
  return input;
}

// ---- Crossings: 8 bytes an edge (first row, count of rows), 4 bytes a value
let edgeBuf: usize = 0, edgeCap: i32 = 0, edges: i32 = 0;
let vals: usize = 0, valsCap: i32 = 0, nv: i32 = 0;
/** The rows to find, and whether an edge had rows outside them. */
let lo: f64 = 0, hi: f64 = 0, cut: bool = false;

/** Starts an edge of `k` rows from row `top`; returns the address of its first value. */
function edge(top: i32, k: i32): usize {
  if (edges == edgeCap) {
    edgeCap = max(256, edgeCap * 2);
    edgeBuf = grown(edgeBuf, <usize>edges << 3, <usize>edgeCap << 3);
  }
  store<i32>(edgeBuf + (<usize>edges << 3), top);
  store<i32>(edgeBuf + (<usize>edges << 3), k, 4);
  edges++;
  const n = nv, need = n + k;
  if (need > valsCap) {
    let cap = max(1024, valsCap * 2);
    while (cap < need) cap *= 2;
    vals = grown(vals, <usize>n << 2, <usize>cap << 2);
    valsCap = cap;
  }
  nv = need;
  return vals + (<usize>n << 2);
}

function lineRows(x0: f64, y0: f64, x1: f64, y1: f64, down: i32): void {
  const a = max(y0, lo), b = min(y1, hi);
  if (a != y0 || b != y1) cut = true;
  if (a >= b) return;
  const slope = f32(x1 - x0) / f32(y1 - y0), h = HALF * 2 + down;
  let r = int(a);
  const end = int(b), top = int(y0);
  let o = edge(r, end - r);
  if (a == y0) { store<i32>(o, int(x0) * 2 + h); o += 4; r++; }
  // four rows at a time, while float32 holds every whole number of the edge
  if (abs(x0) <= 8388608.0 && abs(x1) <= 8388608.0 && y1 - y0 <= 8388608.0) {
    const xs = f32x4.splat(f32(x0)), k = f32x4.splat(slope), hs = i32x4.splat(h);
    let d = i32x4.add(i32x4.splat(r - top), i32x4(0, 1, 2, 3));
    for (; r + 4 <= end; r += 4, o += 16) {
      const x = f32x4.nearest(f32x4.add(f32x4.mul(f32x4.convert_i32x4_s(d), k), xs));
      v128.store(o, i32x4.add(i32x4.shl(i32x4.trunc_sat_f32x4_s(x), 1), hs));
      d = i32x4.add(d, i32x4.splat(4));
    }
  }
  for (; r < end; r++, o += 4) store<i32>(o, int(f64(nearest(f32(f64(f32(f64(r) - y0) * slope) + x0)))) * 2 + h);
}

function curveRows(x0: f64, y0: f64, cx: f64, cy: f64, x1: f64, y1: f64, down: i32): void {
  const a = max(y0, lo), b = min(y1, hi);
  if (a != y0 || b != y1) cut = true;
  if (a >= b) return;
  let n = int((y1 - y0) * 2.0);
  const R = f32(1.0 / ((y1 - y0) * 2.0));
  let dx = f32((cx - x0) * 2.0) * R, dy = f32((cy - y0) * 2.0) * R;
  const ddx = f32((x1 - 2.0 * cx + x0) * 2.0) * R * R, ddy = f32((y1 - 2.0 * cy + y0) * 2.0) * R * R;
  let x = f32(x0), y = f32(y0);
  const h = HALF * 2 + down, from = int(a), end = int(b);
  let o = edge(from, end - from);
  if (a == y0) { store<i32>(o, int(x0) * 2 + h); o += 4; }
  for (let r = int(y0) + 1; r < end; r++) {
    for (const row = f64(r); f64(y) < row && n >= 0; n--) {
      y += dy;
      x += dx;
      dy += ddy;
      dx += ddx;
    }
    if (r >= from) { store<i32>(o, int(f64(nearest(x))) * 2 + h); o += 4; }
  }
}

function curvePart(x0: f64, y0: f64, cx: f64, cy: f64, x1: f64, y1: f64, wide: bool, depth: i32): void {
  if (depth < 16 && (abs(y1 - y0) > 256.0 || (wide && abs(x1 - x0) > 256.0))) {
    const ax = mid(cx, x0), ay = mid(cy, y0), bx = mid(cx, x1), by = mid(cy, y1);
    const mx = mid(ax, bx), my = mid(ay, by);
    curvePart(x0, y0, ax, ay, mx, my, wide, depth + 1);
    curvePart(mx, my, bx, by, x1, y1, wide, depth + 1);
    return;
  }
  if (y0 == y1) return;
  const down = i32(y1 > y0);
  if (!down) {
    const tx = x0, ty = y0;
    x0 = x1; y0 = y1; x1 = tx; y1 = ty;
  }
  cy = min(y1, max(y0, cy));
  if (fastLen(mid(x0, x1) - cx, mid(y0, y1) - cy) < 2.0) lineRows(x0, y0, x1, y1, down);
  else curveRows(x0, y0, cx, cy, x1, y1, down);
}

function curve(x0: f64, y0: f64, cx: f64, cy: f64, x1: f64, y1: f64, wide: bool): void {
  if (min(y0, y1) - cy > 2.0 || cy - max(y0, y1) > 2.0) {
    const t = Math.round(((y0 - cy) * 65536.0) / (y0 - 2.0 * cy + y1));
    const ax = fixMul(cx - x0, t) + x0, ay = fixMul(cy - y0, t) + y0, bx = fixMul(x1 - cx, t) + cx, by = fixMul(y1 - cy, t) + cy;
    const mx = fixMul(bx - ax, t) + ax, my = fixMul(by - ay, t) + ay;
    curvePart(x0, y0, ax, ay, mx, my, wide, 1);
    curvePart(mx, my, bx, by, x1, y1, wide, 1);
    return;
  }
  curvePart(x0, y0, cx, cy, x1, y1, wide, 0);
}

// ---- scanFill
let ma: f64 = 0, mb: f64 = 0, mc: f64 = 0, md: f64 = 0, ratio: f64 = 0;

// @ts-ignore: decorator
@inline function num(p: usize, k: i32): f64 { return load<f64>(p + (<usize>k << 3)); }
// @ts-ignore: decorator
@inline function T(p: usize, k: i32): f64 { return Math.floor(ma * num(p, k) + mc * num(p, k + 1) + 0.5); }
// @ts-ignore: decorator
@inline function U(p: usize, k: i32): f64 { return Math.floor(mb * num(p, k) + md * num(p, k + 1) + 0.5); }
// @ts-ignore: decorator
@inline function mix(p: f64, q: f64): f64 { return p + Math.floor(((q - p) * ratio + 32768.0) / 65536.0); }

function midControl(p: usize, i: i32): bool {
  return num(p, i) == 2.0 && num(p, i + 1) * 2.0 == num(p, i - 2) + num(p, i + 3) && num(p, i + 2) * 2.0 == num(p, i - 1) + num(p, i + 4);
}

/** Scans the path of `n` numbers at the address of `reserve` (`morph`: its end follows it, `R` = the ratio times
 *  65535, rounded). Returns the count of numbers in the rectangles; `rects`, `box` and `wasCut` have the rest. */
export function scan(n: i32, morph: bool, R: f64, a: f64, b: f64, c: f64, d: f64, wide: bool, odd: i32, from: f64, to: f64): i32 {
  nv = 0; edges = 0; lo = from; hi = to; cut = false;
  ma = a; mb = b; mc = c; md = d; ratio = R;
  const p = input, e = input + (<usize>n << 3), ox = f64(odd);
  let x: f64 = 0, y: f64 = 0;
  for (let k = 0; k < n;) {
    const op = num(p, k);
    const at = op == 0.0 || op == 1.0 ? k + 1 : k + 3;
    let nx = T(p, at), ny = U(p, at);
    if (morph) { nx = mix(nx, T(e, at)); ny = mix(ny, U(e, at)); }
    if (op == 1.0) {
      if (ny > y) lineRows(x + ox, y, nx + ox, ny, 1);
      else if (ny < y) lineRows(nx + ox, ny, x + ox, y, 0);
    } else if (op != 0.0) {
      let cx: f64, cy: f64;
      if (morph) {
        const mp = midControl(p, k), me = midControl(e, k);
        cx = mix(mp ? mid(T(p, k - 2), T(p, k + 3)) : T(p, k + 1), me ? mid(T(e, k - 2), T(e, k + 3)) : T(e, k + 1));
        cy = mix(mp ? mid(U(p, k - 2), U(p, k + 3)) : U(p, k + 1), me ? mid(U(e, k - 2), U(e, k + 3)) : U(e, k + 1));
      } else { cx = T(p, k + 1); cy = U(p, k + 1); }
      curve(x + ox, y, cx + ox, cy, nx + ox, ny, wide);
    }
    x = nx; y = ny;
    k = at + 2;
  }
  return spans(false, odd);
}

/** Scans the edges of an `EdgeScan`: `n` numbers at the address of `reserve`, for each edge 1, x0, y0, x1, y1 (straight)
 *  or 2, x0, y0, cx, cy, x1, y1 (a curve). Returns as `scan`. */
export function scanEdges(n: i32, nonzero: bool, wide: bool, odd: i32, from: f64, to: f64): i32 {
  nv = 0; edges = 0; lo = from; hi = to; cut = false;
  const p = input, ox = f64(odd);
  for (let k = 0; k < n;) {
    const x0 = num(p, k + 1) + ox, y0 = num(p, k + 2);
    if (num(p, k) == 1.0) {
      const x1 = num(p, k + 3) + ox, y1 = num(p, k + 4);
      if (y1 > y0) lineRows(x0, y0, x1, y1, 1);
      else if (y1 < y0) lineRows(x1, y1, x0, y0, 0);
      k += 5;
    } else {
      curve(x0, y0, num(p, k + 3) + ox, num(p, k + 4), num(p, k + 5) + ox, num(p, k + 6), wide);
      k += 7;
    }
  }
  return spans(nonzero, odd);
}

// ---- spans
let startsBuf: usize = 0, startsCap: i32 = 0;
/** For each edge: the order by first row (4 bytes); the address of the next and of the end value (8 bytes). */
let orderBuf: usize = 0, liveBuf: usize = 0, orderCap: i32 = 0;
/** The active edges in column order: the value of the row and the edge (8 bytes). */
let actBuf: usize = 0;
/** The spans of the row before and of this row (a, b with HALF, first row, unused: 16 bytes). */
let prevBuf: usize = 0, prevCap: i32 = 0, curBuf: usize = 0, curCap: i32 = 0;
let outBuf: usize = 0, outCap: i32 = 0;

export function rects(): usize { return outBuf; }
/** The address of the box of the rectangles (x0, y0, x1, y1, i32 each). */
export const box: usize = memory.data(16);
export function wasCut(): bool { return cut; }

function spans(nonzero: bool, ox: i32): i32 {
  const ne = edges, eb = edgeBuf;
  if (!ne) return 0;
  let r0 = i32.MAX_VALUE, r1 = i32.MIN_VALUE;
  for (let e = 0; e < ne; e++) {
    const t = load<i32>(eb + (<usize>e << 3)), b = t + load<i32>(eb + (<usize>e << 3), 4) - 1;
    r0 = min(r0, t);
    r1 = max(r1, b);
  }
  const nr = r1 - r0 + 1;
  if (startsCap < nr + 1) { startsCap = max(nr + 1, max(1024, startsCap * 2)); startsBuf = heap.alloc(<usize>startsCap << 2); }
  if (orderCap < ne) {
    orderCap = max(ne, max(256, orderCap * 2));
    orderBuf = heap.alloc(<usize>orderCap << 2);
    liveBuf = heap.alloc(<usize>orderCap << 3);
    // one more: the insertion sort looks one entry before the first
    actBuf = heap.alloc((<usize>orderCap + 1) << 3) + 8;
  }
  if (!curCap) { curCap = prevCap = 256; curBuf = heap.alloc(4096); prevBuf = heap.alloc(4096); }
  if (!outCap) { outCap = 4096; outBuf = heap.alloc(<usize>outCap << 2); }
  const starts = startsBuf, order = orderBuf, live = liveBuf, act = actBuf;
  let prev = prevBuf, cur = curBuf, out = outBuf;
  memory.fill(starts, 0, <usize>(nr + 1) << 2);
  for (let e = 0; e < ne; e++) {
    const at = starts + (<usize>(load<i32>(eb + (<usize>e << 3)) - r0 + 1) << 2);
    store<i32>(at, load<i32>(at) + 1);
  }
  for (let r = 1, s = 0; r <= nr; r++) { s += load<i32>(starts + (<usize>r << 2)); store<i32>(starts + (<usize>r << 2), s); }
  let vp = vals;
  for (let e = 0; e < ne; e++) {
    const q = eb + (<usize>e << 3), at = starts + (<usize>(load<i32>(q) - r0) << 2), s = load<i32>(at), l = live + (<usize>e << 3);
    store<u32>(l, <u32>vp);
    vp += <usize>load<i32>(q, 4) << 2;
    store<u32>(l, <u32>vp, 4);
    store<i32>(order + (<usize>s << 2), e);
    store<i32>(at, s + 1);
  }
  // below every value: the insertion sort stops there
  store<i32>(act - 8, i32.MIN_VALUE);

  const off = HALF + ox, offs = i32x4(off, 0, off, 0);
  let nt = 0, bmin = i32x4.splat(i32.MAX_VALUE), bmax = i32x4.splat(i32.MIN_VALUE);
  let np: usize = 0, prevRow = 0, any = false, na: usize = 0, nx = 0;
  // one step past the last row closes the spans that are still open
  for (let r = 0; r <= nr; r++) {
    if (r < nr) {
      while (nx < ne) {
        const e = load<i32>(order + (<usize>nx << 2));
        if (load<i32>(eb + (<usize>e << 3)) - r0 != r) break;
        store<u32>(act + na, <u32>(live + (<usize>e << 3)), 4);
        na += 8;
        nx++;
      }
      let w = act;
      for (let k = act, ke = act + na; k < ke; k += 8) {
        const l = <usize>load<u32>(k, 4), p = <usize>load<u32>(l);
        if (p == <usize>load<u32>(l, 4)) continue;
        store<u32>(l, <u32>(p + 4));
        const v = load<i32>(p);
        let q = w - 8;
        while (load<i32>(q) > v) { store<u64>(q, load<u64>(q), 8); q -= 8; }
        store<i32>(q, v, 8);
        store<u32>(q, <u32>l, 12);
        w += 8;
      }
      na = w - act;
      if (!na) {
        r = nx < ne ? load<i32>(eb + (<usize>load<i32>(order + (<usize>nx << 2)) << 3)) - r0 - 1 : nr - 1;
        continue;
      }
    }
    const j: usize = r < nr ? na : 0, row = r0 + r;
    const room = i32(j >> 4) + 1;
    if (curCap < room) { curCap = room * 2; cur = heap.alloc(<usize>curCap << 4); }
    let nc: usize = 0;
    if (nonzero) {
      let w = 0, from = 0;
      for (let k: usize = 0; k < j; k += 8) {
        const v = load<i32>(act + k), col = v >> 1;
        if (!w) from = col;
        w += (v & 1) * 2 - 1;
        if (!w && from != col) {
          store<i32>(cur + nc, from); store<i32>(cur + nc, col, 4); store<i32>(cur + nc, row, 8);
          nc += 16;
        }
      }
    } else {
      for (let k: usize = 8; k < j; k += 16) {
        const a = load<i32>(act + k - 8) >> 1, b = load<i32>(act + k) >> 1;
        if (a != b) {
          store<i32>(cur + nc, a); store<i32>(cur + nc, b, 4); store<i32>(cur + nc, row, 8);
          nc += 16;
        }
      }
    }
    const end = prevRow + 1, on = any && row == end;
    const need = nt + i32(np >> 2);
    if (outCap < need) {
      outCap = max(outCap * 2, need);
      out = grown(out, <usize>nt << 2, <usize>outCap << 2);
    }
    for (let p: usize = 0, q: usize = 0; p < np; p += 16) {
      const pa = load<i32>(prev + p), pb = load<i32>(prev + p, 4);
      if (on) {
        while (q < nc) {
          const qa = load<i32>(cur + q);
          if (qa > pa || (qa == pa && load<i32>(cur + q, 4) >= pb)) break;
          q += 16;
        }
        if (q < nc && load<i32>(cur + q) == pa && load<i32>(cur + q, 4) == pb) {
          store<i32>(cur + q, load<i32>(prev + p, 8), 8);
          q += 16;
          continue;
        }
      }
      // (a, top, b, end)
      let v = i32x4.splat(pa);
      v = i32x4.replace_lane(v, 1, load<i32>(prev + p, 8));
      v = i32x4.replace_lane(v, 2, pb);
      v = i32x4.sub(i32x4.replace_lane(v, 3, end), offs);
      v128.store(out + (<usize>nt << 2), f32x4.convert_i32x4_s(v));
      bmin = i32x4.min_s(bmin, v);
      bmax = i32x4.max_s(bmax, v);
      nt += 4;
    }
    const t = prev, tc = prevCap;
    prev = cur; prevCap = curCap;
    cur = t; curCap = tc;
    np = nc;
    prevRow = row;
    any = true;
  }
  prevBuf = prev; curBuf = cur; outBuf = out;
  store<i32>(box, i32x4.extract_lane(bmin, 0));
  store<i32>(box, i32x4.extract_lane(bmin, 1), 4);
  store<i32>(box, i32x4.extract_lane(bmax, 2), 8);
  store<i32>(box, i32x4.extract_lane(bmax, 3), 12);
  return nt;
}
