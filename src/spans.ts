// The span runs of the rasteriser of the Flash Player plugin. Flash Player paints each px row in runs, and the colour
// transform of a bitmap fill with alpha takes a float path or a table path by the run. A run
// ends at each edge of a layer that shows there (measured). docs/RENDERING.md has the rules.
// Two neighbour px are in one run when the same layers cover each of them whole since the last opaque layer that
// covers each whole, and no layer covers either of them in part (an edge px). So a layer cuts the runs of a row only
// at the ends of what it covers: an opaque layer that covers px whole makes them one new run, any other layer that
// covers px whole cuts at its ends, and px that a layer covers in part become edge px. Each px row holds its runs as
// a sorted list, so a layer costs its rows and its ends there, not its px. Only the rows that a bitmap fill on the
// table path covers (`need`) are found: the runs of the other rows are never read.

/** The layers and rows of a frame for a worker (`SpanRuns.pack`). */
export interface SpanPack {
  w: number;
  h: number;
  ss: number;
  rects: Float32Array;
  layers: Float64Array;
  needed: Uint8Array;
}

/** The runs of one frame: the layers in paint order and the rows to find, then `float`. Units: samples (`ss` x `ss`
 *  a px), rows top down. */
export class SpanRuns {
  /** The runs of each px row to find, in order: start px * 2 + edge (1: px that a layer covers in part). A row
   *  starts as one run from px 0. */
  private rows: (Int32Array | undefined)[];
  private counts: Int32Array;
  /** 1: px row to find. */
  private needed: Uint8Array;
  private any = false;
  /** The layers in paint order. */
  private list: { rects: Float32Array; tx: number; ty: number; opaque: boolean }[] = [];
  /** The rectangles of the open layer by px row: a list per row (`head`, `next`) of x0, x1 and the sample rows. */
  private head: Int32Array;
  private next = new Int32Array(256);
  private seg = new Int32Array(768);
  private used: number[] = [];
  /** Scratch of one row: the column steps of the coverage, the ops (start px, end px, kind), the new runs. */
  private steps = new Int32Array(64);
  private ops = new Int32Array(96);
  private out = new Int32Array(64);

  constructor(readonly w: number, readonly h: number, readonly ss: number) {
    this.rows = new Array<Int32Array | undefined>(h);
    this.counts = new Int32Array(h).fill(1);
    this.needed = new Uint8Array(h);
    this.head = new Int32Array(h).fill(-1);
  }

  /** Adds a layer: rectangles of samples (`rects`: x0, y0, x1, y1, as scan.ts gives them; one layer's rectangles do
   *  not overlap) moved by `tx`, `ty`. `opaque`: the paint has alpha 255 in every px. */
  layer(rects: Float32Array, tx: number, ty: number, opaque: boolean) {
    this.list.push({ rects, tx, ty, opaque });
  }

  /** The sample rows y0 to y1 - 1 have a bitmap fill on the table path: `float` finds their runs. */
  need(y0: number, y1: number) {
    const ss = this.ss;
    for (let py = Math.max(0, Math.floor(y0 / ss)); py < Math.min(this.h, Math.ceil(y1 / ss)); py++) this.needed[py] = 1;
    this.any = true;
  }

  /** The layers and the rows to find in one message for a worker (`SpanRuns.unpack`): the rectangles of the layers in
   *  order (copied as they are), for each layer its count of rectangles, its move and its opaque mark (4 numbers),
   *  the rows. Null: no row to find. */
  pack(): SpanPack | null {
    if (!this.any) return null;
    let total = 0;
    for (const l of this.list) total += l.rects.length;
    const rects = new Float32Array(total), layers = new Float64Array(this.list.length * 4);
    let o = 0;
    this.list.forEach((l, k) => {
      rects.set(l.rects, o);
      o += l.rects.length;
      layers[k * 4] = l.rects.length / 4;
      layers[k * 4 + 1] = l.tx;
      layers[k * 4 + 2] = l.ty;
      layers[k * 4 + 3] = l.opaque ? 1 : 0;
    });
    return { w: this.w, h: this.h, ss: this.ss, rects, layers, needed: this.needed.slice() };
  }

  /** The runs of a frame from `pack`, ready for `float`. */
  static unpack(p: SpanPack): SpanRuns {
    const s = new SpanRuns(p.w, p.h, p.ss);
    s.needed.set(p.needed);
    s.any = true;
    let o = 0;
    for (let k = 0; k < p.layers.length; k += 4) {
      const n = p.layers[k]! * 4;
      s.list.push({ rects: p.rects.subarray(o, o + n), tx: p.layers[k + 1]!, ty: p.layers[k + 2]!, opaque: p.layers[k + 3] === 1 });
      o += n;
    }
    return s;
  }

  /** A layer on the rows to find. */
  private add(rects: Float32Array, tx: number, ty: number, opaque: boolean) {
    const { w, h, ss, head, used, needed } = this;
    let n = 0;
    for (let i = 0; i < rects.length; i += 4) {
      const x0 = Math.max(0, rects[i]! + tx), y0 = Math.max(0, rects[i + 1]! + ty);
      const x1 = Math.min(w * ss, rects[i + 2]! + tx), y1 = Math.min(h * ss, rects[i + 3]! + ty);
      if (x1 <= x0 || y1 <= y0) continue;
      for (let py = Math.floor(y0 / ss); py * ss < y1; py++) {
        if (!needed[py]) continue;
        if (n === this.next.length) this.grow();
        if (head[py] === -1) used.push(py);
        this.seg[n * 3] = x0;
        this.seg[n * 3 + 1] = x1;
        this.seg[n * 3 + 2] = Math.min(y1, (py + 1) * ss) - Math.max(y0, py * ss);
        this.next[n] = head[py]!;
        head[py] = n++;
      }
    }
    for (const py of used) {
      this.apply(py, this.rowOps(py), opaque);
      head[py] = -1;
    }
    used.length = 0;
  }

  private grow() {
    const nx = new Int32Array(this.next.length * 2), sg = new Int32Array(this.seg.length * 2);
    nx.set(this.next);
    sg.set(this.seg);
    this.next = nx;
    this.seg = sg;
  }

  /** The ops of the open layer on px row `py` into `ops`: px intervals in order, kind 1 where the layer covers all
   *  samples of each px, 2 where it covers some. Returns their count (3 numbers an op). */
  private rowOps(py: number): number {
    const ss = this.ss, full = ss;
    // the steps of the covered sample rows over the columns: column * 16 + 8 + change (the change is -4..4)
    let k = 0;
    for (let s = this.head[py]!; s !== -1; s = this.next[s]!) {
      if (k + 2 > this.steps.length) { const t = new Int32Array(this.steps.length * 2); t.set(this.steps); this.steps = t; }
      const r = this.seg[s * 3 + 2]!;
      this.steps[k++] = this.seg[s * 3]! * 16 + 8 + r;
      this.steps[k++] = this.seg[s * 3 + 1]! * 16 + 8 - r;
    }
    const st = this.steps;
    // a row has few steps: an insertion sort, without a view of the array
    if (k > 32) st.subarray(0, k).sort();
    else {
      for (let i = 1; i < k; i++) {
        const v = st[i]!;
        let j = i - 1;
        while (j >= 0 && st[j]! > v) { st[j + 1] = st[j]!; j--; }
        st[j + 1] = v;
      }
    }
    // room for every op: each column step ends at most two ops
    if (this.ops.length < 6 * k + 6) this.ops = new Int32Array(12 * k + 12);
    const ops = this.ops;
    let no = 0, level = 0;
    // the ops go out as the columns go by: `x` is where the ops end so far, `t1` the end of the last touched interval
    // (px), `f0` the start column of the open full stretch (-1: none).
    let x = -1, t1 = -1, f0 = -1;
    for (let i = 0; i < k;) {
      const col = st[i]! >> 4;
      const before = level;
      for (; i < k && st[i]! >> 4 === col; i++) level += (st[i]! & 15) - 8;
      if (before === full && level !== full && f0 >= 0) {
        const a = Math.ceil(f0 / ss), b = Math.floor(col / ss);
        if (b > a) {
          no = emit(ops, no, x, a, 2);
          no = emit(ops, no, a, b, 1);
          x = b;
        }
        f0 = -1;
      }
      if (level === full && before !== full) f0 = col;
      if (before === 0 && level > 0) {
        const a = Math.floor(col / ss);
        if (t1 < 0) x = a;
        else if (a > t1) { no = emit(ops, no, x, t1, 2); x = a; }
      }
      if (level === 0 && before > 0) t1 = Math.ceil(col / ss);
    }
    if (t1 >= 0) no = emit(ops, no, x, t1, 2);
    return no;
  }

  /** Applies the `no` ops (`ops`) of a layer to the runs of px row `py`: one walk over the runs from the one at the
   *  first op to the one at the end of the last op, into `out`; the runs before and after stay as they are. */
  private apply(py: number, no: number, opaque: boolean) {
    const runs = this.rows[py] ?? new Int32Array(16);
    const nr = this.counts[py]!, w = this.w, ops = this.ops;
    const a = ops[0]!, b = ops[no - 2]!;
    let lo = 0, hi = nr - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (runs[mid]! >> 1 <= a) lo = mid; else hi = mid - 1; }
    const r0 = lo;
    lo = r0; hi = nr;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (runs[mid]! >> 1 >= b) hi = mid; else lo = mid + 1; }
    const r1 = lo, xEnd = r1 < nr ? runs[r1]! >> 1 : w;
    let out = this.out, n = 0;
    // each piece between two bounds of the runs and the ops: a new run where a run or an op starts or an op ends,
    // unless it joins the run before (edge px next to edge px, px inside one opaque op)
    let r = r0, o = 0, x = runs[r0]! >> 1;
    while (x < xEnd) {
      while (r + 1 < nr && runs[r + 1]! >> 1 <= x) r++;
      while (o < no && ops[o + 1]! <= x) o += 3;
      const inOp = o < no && ops[o]! <= x, kind = inOp ? ops[o + 2]! : 0;
      let end = r + 1 < nr ? runs[r + 1]! >> 1 : w;
      if (o < no) end = Math.min(end, inOp ? ops[o + 1]! : ops[o]!);
      const edge = kind === 2 ? 1 : kind === 1 && opaque ? 0 : runs[r]! & 1;
      const join = n > 0 && ((edge === 1 && (out[n - 1]! & 1) === 1) || (kind === 1 && opaque && ops[o] !== x));
      if (!join) {
        if (n === out.length) { const t = new Int32Array(n * 2); t.set(out); out = t; }
        out[n++] = x * 2 + edge;
      }
      x = end;
    }
    // a run of less than 16 px never takes the float path: a later layer only cuts it or puts a new run in its
    // place. It becomes an edge run, and edge runs next to each other join, so the rows keep few runs.
    let m = 0;
    for (let i = 0; i < n; i++) {
      const s = out[i]! >> 1, e = i + 1 < n ? out[i + 1]! >> 1 : xEnd;
      const v = e - s < 16 ? s * 2 + 1 : out[i]!;
      if (v & 1 && m > 0 && out[m - 1]! & 1) continue;
      out[m++] = v;
    }
    n = m;
    this.out = out;
    // the row: runs before r0, the new runs, runs from r1 on
    const len = r0 + n + (nr - r1);
    let dst = runs;
    if (dst.length < len) {
      dst = new Int32Array(len * 2);
      dst.set(runs.subarray(0, r0));
      dst.set(runs.subarray(r1, nr), r0 + n);
    } else dst.copyWithin(r0 + n, r1, nr);
    dst.set(out.subarray(0, n), r0);
    this.rows[py] = dst;
    this.counts[py] = len;
  }

  /** One byte a px, rows top down: 255 where the plugin takes the float path, 0 the table path (and in the rows not
   *  to find). The float path takes groups of 4 px of a run of 16 px or more without edge px. */
  float(): Uint8Array {
    const { w, h } = this, out = new Uint8Array(w * h);
    if (!this.any) return out;
    for (const l of this.list) this.add(l.rects, l.tx, l.ty, l.opaque);
    for (let y = 0; y < h; y++) {
      if (!this.needed[y]) continue;
      const runs = this.rows[y], row = y * w;
      // a row that no layer touched: one run
      if (!runs) { if (w >= 16) out.fill(255, row, row + w - (w % 4)); continue; }
      const nr = this.counts[y]!;
      for (let r = 0; r < nr; r++) {
        if (runs[r]! & 1) continue;
        const s = runs[r]! >> 1, n = (r + 1 < nr ? runs[r + 1]! >> 1 : w) - s;
        if (n >= 16) out.fill(255, row + s, row + s + n - (n % 4));
      }
    }
    return out;
  }
}

/** Adds op `a`..`b` of `kind` after the `no` numbers of `ops` (it joins the op before when that ends at `a` with the
 *  same kind); returns the new count. */
function emit(ops: Int32Array, no: number, a: number, b: number, kind: number): number {
  if (b <= a) return no;
  if (no && ops[no - 2] === a && ops[no - 1] === kind) { ops[no - 2] = b; return no; }
  ops[no] = a; ops[no + 1] = b; ops[no + 2] = kind;
  return no + 3;
}
