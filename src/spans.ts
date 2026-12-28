// The span runs of the rasteriser of the Flash Player plugin. Flash Player paints each px row in runs, and the colour
// transform of a bitmap fill with alpha takes a float path or a table path by the run. A run
// ends at each edge of a layer that shows there (measured). docs/RENDERING.md has the rules.
// Two neighbour px are in one run when the same layers cover each of them whole since the last opaque layer that
// covers each whole, and no layer covers either of them in part (an edge px). So a layer cuts the runs of a row only
// at the ends of what it covers: an opaque layer that covers px whole makes them one new run, any other layer that
// covers px whole cuts at its ends, and px that a layer covers in part become edge px. Each px row holds two bits a px:
// a run starts here, and an edge px. A layer sets and clears them a word of 32 px at a time. Only the rows that a bitmap
// fill on the table path covers (`need`) are found: the runs of the other rows are never read.

/** The layers and rows of a frame for a worker (`SpanRuns.pack`). Most layers of a frame were in the frame before, so
 *  the worker keeps the rectangles that it got (`KeptRects`): `rects` has only those that are new to it, one list after
 *  the other, and `fresh` their ids and lengths (2 numbers each). `clear`: it forgets the lists before these. */
export interface SpanPack {
  w: number;
  h: number;
  ss: number;
  rects: Float32Array;
  fresh: Float64Array;
  clear: boolean;
  layers: Float64Array;
  needed: Uint8Array;
}

/** The lists of rectangles that a worker has, by id. */
export type KeptRects = Map<number, Float32Array>;

/** The lists of rectangles that one worker got, as the sender knows them. */
export interface SentRects { ids: WeakMap<Float32Array, number>; next: number; numbers: number }
export const sentRects = (): SentRects => ({ ids: new WeakMap(), next: 0, numbers: 0 });
/** The numbers of the lists that a worker keeps (4 bytes each). Past it the next message starts again from none. */
const KEEP_NUMBERS = 1 << 23;

/** The runs of one frame: the layers in paint order and the rows to find, then `float`. Units: samples (`ss` x `ss`
 *  a px), rows top down. */
export class SpanRuns {
  /** The bits of the px rows, `words` words a row: a run starts at the px (`cuts`), a layer covers the px in part
   *  (`edges`). Made by `float`. */
  private cuts = new Int32Array(0);
  private edges = new Int32Array(0);
  private readonly words: number;
  /** 1: px row to find. */
  private needed: Uint8Array;
  /** True when a row is to be found (`need`). */
  any = false;
  /** The layers in paint order. */
  private list: { rects: Float32Array; tx: number; ty: number; opaque: boolean }[] = [];
  /** The rectangles of the open layer by px row: a list per row (`head`, `next`) of x0, x1 and the sample rows. */
  private head: Int32Array;
  private next = new Int32Array(256);
  private seg = new Int32Array(768);
  private used: number[] = [];
  /** Of the open layer by px row, 5 numbers: the least and the largest x0, the least and the largest x1, the sum of the
   *  sample rows. */
  private spread: Int32Array;
  /** Scratch of one row: the column steps of the coverage. */
  private steps = new Int32Array(64);

  constructor(readonly w: number, readonly h: number, readonly ss: number) {
    // a cut can be at px `w`
    this.words = (w >> 5) + 1;
    this.needed = new Uint8Array(h);
    this.head = new Int32Array(h).fill(-1);
    this.spread = new Int32Array(h * 5);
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

  /** The layers and the rows to find in one message for the worker that got `sent`: the rectangles that it does not
   *  have, for each layer the id of its rectangles, its move and its opaque mark (4 numbers), the rows. */
  pack(sent: SentRects): SpanPack {
    const clear = sent.numbers > KEEP_NUMBERS;
    if (clear) { sent.ids = new WeakMap(); sent.numbers = 0; }
    const layers = new Float64Array(this.list.length * 4), fresh: Float32Array[] = [], heads: number[] = [];
    let total = 0;
    this.list.forEach((l, k) => {
      let id = sent.ids.get(l.rects);
      if (id === undefined) {
        sent.ids.set(l.rects, (id = sent.next++));
        fresh.push(l.rects);
        heads.push(id, l.rects.length);
        total += l.rects.length;
      }
      layers[k * 4] = id;
      layers[k * 4 + 1] = l.tx;
      layers[k * 4 + 2] = l.ty;
      layers[k * 4 + 3] = l.opaque ? 1 : 0;
    });
    sent.numbers += total;
    const rects = new Float32Array(total);
    let o = 0;
    for (const f of fresh) { rects.set(f, o); o += f.length; }
    return { w: this.w, h: this.h, ss: this.ss, rects, fresh: new Float64Array(heads), clear, layers, needed: this.needed };
  }

  /** The runs of a frame from `pack`, ready for `float`, in the worker that keeps `kept`. */
  static unpack(p: SpanPack, kept: KeptRects): SpanRuns {
    const s = new SpanRuns(p.w, p.h, p.ss);
    s.needed.set(p.needed);
    s.any = true;
    if (p.clear) kept.clear();
    for (let k = 0, o = 0; k < p.fresh.length; k += 2) {
      const n = p.fresh[k + 1]!;
      kept.set(p.fresh[k]!, p.rects.subarray(o, o + n));
      o += n;
    }
    for (let k = 0; k < p.layers.length; k += 4) {
      s.list.push({ rects: kept.get(p.layers[k]!)!, tx: p.layers[k + 1]!, ty: p.layers[k + 2]!, opaque: p.layers[k + 3] === 1 });
    }
    return s;
  }

  /** A layer on the rows to find. */
  private add(rects: Float32Array, tx: number, ty: number, opaque: boolean) {
    const { ss, head, used, needed, spread } = this;
    const right = this.w * ss, bottom = this.h * ss;
    let n = 0;
    for (let i = 0; i < rects.length; i += 4) {
      const x0 = Math.max(0, rects[i]! + tx) | 0, y0 = Math.max(0, rects[i + 1]! + ty) | 0;
      const x1 = Math.min(right, rects[i + 2]! + tx) | 0, y1 = Math.min(bottom, rects[i + 3]! + ty) | 0;
      if (x1 <= x0 || y1 <= y0) continue;
      for (let py = (y0 / ss) | 0; py * ss < y1; py++) {
        if (!needed[py]) continue;
        if (n === this.next.length) this.grow();
        const r = Math.min(y1, (py + 1) * ss) - Math.max(y0, py * ss), k = py * 5, before = head[py]!;
        if (before === -1) {
          used.push(py);
          spread[k] = spread[k + 1] = x0;
          spread[k + 2] = spread[k + 3] = x1;
          spread[k + 4] = r;
        } else {
          if (x0 < spread[k]!) spread[k] = x0;
          if (x0 > spread[k + 1]!) spread[k + 1] = x0;
          if (x1 < spread[k + 2]!) spread[k + 2] = x1;
          if (x1 > spread[k + 3]!) spread[k + 3] = x1;
          spread[k + 4]! += r;
        }
        this.seg[n * 3] = x0;
        this.seg[n * 3 + 1] = x1;
        this.seg[n * 3 + 2] = r;
        this.next[n] = before;
        head[py] = n++;
      }
    }
    for (const py of used) {
      const k = py * 5, in0 = spread[k + 1]!, in1 = spread[k + 2]!;
      // rectangles that all share a column are on sample rows of their own (they do not overlap): between the largest
      // x0 and the least x1 the layer covers them all, and it covers no gap
      if (in0 < in1) this.convex(py, spread[k]!, in0, in1, spread[k + 3]!, spread[k + 4] === ss, opaque);
      else this.rowOps(py, opaque);
      head[py] = -1;
    }
    used.length = 0;
  }

  /** The open layer on px row `py` when it covers one stretch of samples `x0` to `x1`, and in each of its sample rows at
   *  least `in0` to `in1`. `full`: it is on every sample row. */
  private convex(py: number, x0: number, in0: number, in1: number, x1: number, full: boolean, opaque: boolean) {
    const ss = this.ss, a = (x0 / ss) | 0, b = Math.ceil(x1 / ss);
    if (full) {
      const p = Math.ceil(in0 / ss), q = (in1 / ss) | 0;
      if (q > p) {
        this.part(py, a, p);
        this.whole(py, p, q, opaque);
        this.part(py, q, b);
        return;
      }
    }
    this.part(py, a, b);
  }

  private grow() {
    const nx = new Int32Array(this.next.length * 2), sg = new Int32Array(this.seg.length * 2);
    nx.set(this.next);
    sg.set(this.seg);
    this.next = nx;
    this.seg = sg;
  }

  /** The open layer on px row `py`, any rectangles: px intervals where it covers all samples of each px (`whole`), and
   *  where it covers some (`part`). */
  private rowOps(py: number, opaque: boolean) {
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
    let level = 0;
    // the intervals go out as the columns go by: `x` is where they end so far, `t1` the end of the last touched interval
    // (px), `f0` the start column of the open full stretch (-1: none).
    let x = -1, t1 = -1, f0 = -1;
    for (let i = 0; i < k;) {
      const col = st[i]! >> 4;
      const before = level;
      for (; i < k && st[i]! >> 4 === col; i++) level += (st[i]! & 15) - 8;
      if (before === full && level !== full && f0 >= 0) {
        const a = Math.ceil(f0 / ss), b = Math.floor(col / ss);
        if (b > a) {
          this.part(py, x, a);
          this.whole(py, a, b, opaque);
          x = b;
        }
        f0 = -1;
      }
      if (level === full && before !== full) f0 = col;
      if (before === 0 && level > 0) {
        const a = Math.floor(col / ss);
        if (t1 < 0) x = a;
        else if (a > t1) { this.part(py, x, t1); x = a; }
      }
      if (level === 0 && before > 0) t1 = Math.ceil(col / ss);
    }
    if (t1 >= 0) this.part(py, x, t1);
  }

  /** The layer covers the px `a` to `b` - 1 of row `py` whole: a run starts at `a` and at `b`. Under an opaque layer
   *  what was there does not count. */
  private whole(py: number, a: number, b: number, opaque: boolean) {
    const o = py * this.words, cuts = this.cuts;
    if (opaque) {
      setBits(cuts, o, a, b, false);
      setBits(this.edges, o, a, b, false);
    }
    cuts[o + (a >> 5)]! |= 1 << (a & 31);
    cuts[o + (b >> 5)]! |= 1 << (b & 31);
  }

  /** The layer covers the px `a` to `b` - 1 of row `py` in part. */
  private part(py: number, a: number, b: number) {
    if (b > a) setBits(this.edges, py * this.words, a, b, true);
  }

  /** One byte a px, rows top down: 255 where the plugin takes the float path, 0 the table path (and in the rows not
   *  to find). The float path takes groups of 4 px of a run of 16 px or more without edge px. */
  float(): Uint8Array {
    const { w, h } = this, out = new Uint8Array(w * h);
    if (!this.any) return out;
    const W = this.words;
    this.cuts = new Int32Array(W * h);
    this.edges = new Int32Array(W * h);
    for (const l of this.list) this.add(l.rects, l.tx, l.ty, l.opaque);
    const { cuts, edges } = this;
    for (let y = 0; y < h; y++) {
      if (!this.needed[y]) continue;
      const row = y * w, o = y * W;
      // the start of the open run (-1: edge px); the first run of a row starts at px 0
      let start = 0, last = 0;
      for (let i = 0; i < W; i++) {
        // a run ends at a cut and at an edge px, and one starts at the px after an edge px (`last`: from the word before)
        const e = edges[o + i]!, after = (e << 1) | last;
        last = e >>> 31;
        for (let bits = e | after | cuts[o + i]!; bits; bits &= bits - 1) {
          const low = 31 - Math.clz32(bits & -bits), x = i * 32 + low;
          if (start >= 0 && x - start >= 16) out.fill(255, row + start, row + x - ((x - start) % 4));
          start = (e >>> low) & 1 ? -1 : x;
        }
      }
      if (start >= 0 && w - start >= 16) out.fill(255, row + start, row + w - ((w - start) % 4));
    }
    return out;
  }
}

/** Sets (`on`) or clears the bits `a` to `b` - 1 (at least one) of the words of `t` from word `o` on. */
function setBits(t: Int32Array, o: number, a: number, b: number, on: boolean) {
  const i = o + (a >> 5), j = o + ((b - 1) >> 5), first = -1 << (a & 31), last = -1 >>> (31 - ((b - 1) & 31));
  if (i === j) {
    if (on) t[i]! |= first & last;
    else t[i]! &= ~(first & last);
    return;
  }
  if (on) { t[i]! |= first; t[j]! |= last; } else { t[i]! &= ~first; t[j]! &= ~last; }
  for (let k = i + 1; k < j; k++) t[k] = on ? -1 : 0;
}
