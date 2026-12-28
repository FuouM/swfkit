// A test for a tick that shows the same picture as the tick before it. Movies hold a drawing for some frames, so many
// ticks repeat (measured: 2 to 20 % of the ticks of the six movies of the web player). A player that knows it keeps the
// picture on the screen, and draws nothing.
import type { Matrix } from './format/doc';
import type { Instance } from './play';

/** Compares each display list with the one before it: everything that a renderer reads from it. */
export class SamePicture {
  /** What the last list had, in walk order: its numbers, and its objects (filters, patches), compared by identity. */
  private nums = new Float64Array(1024);
  private refs: unknown[] = [];
  private n = 0;
  private k = 0;
  /** The numbers and the objects of the last list. Negative: there is none. */
  private lastN = -1;
  private lastK = -1;
  private same = false;

  /** True when display list `root`, drawn with `view` and `px`, gives the picture of the call before. False can also
   *  mean "not known". An embedded video has frames of its own: do not ask for a movie with one. */
  next(root: Instance, view: Matrix, px: number): boolean {
    this.n = this.k = 0;
    this.same = this.lastN >= 0;
    this.matrix(view);
    this.num(px);
    this.children(root);
    const same = this.same && this.n === this.lastN && this.k === this.lastK;
    this.lastN = this.n;
    this.lastK = this.k;
    this.refs.length = this.k;
    return same;
  }

  /** Forgets the last list: the next one is a new picture. */
  reset() {
    this.lastN = this.lastK = -1;
  }

  private num(v: number) {
    if (this.n === this.nums.length) {
      const t = new Float64Array(this.n * 2);
      t.set(this.nums);
      this.nums = t;
    }
    if (this.nums[this.n] !== v) { this.same = false; this.nums[this.n] = v; }
    this.n++;
  }

  private ref(v: unknown) {
    if (this.refs[this.k] !== v) { this.same = false; this.refs[this.k] = v; }
    this.k++;
  }

  private matrix(m: Matrix) {
    this.num(m.a); this.num(m.b); this.num(m.c); this.num(m.d); this.num(m.tx); this.num(m.ty);
  }

  private children(i: Instance) {
    // the count of the children: two trees with the same objects in another order of parents differ
    this.num(i.children.size);
    for (const c of i.children.values()) {
      this.num(c.char);
      this.num(c.depth);
      this.num(c.clip ?? -1);
      this.num(c.ratio);
      this.num((c.visible ? 1 : 0) + (c.cx ? 2 : 0) + (c.persp ? 4 : 0) + (c.sharp ? 8 : 0) + (c.cache ? 16 : 0));
      this.matrix(c.matrix);
      const x = c.cx;
      if (x) { this.num(x.rm); this.num(x.gm); this.num(x.bm); this.num(x.am); this.num(x.ra); this.num(x.ga); this.num(x.ba); this.num(x.aa); }
      if (c.persp) for (const v of c.persp) this.num(v);
      if (c.cache) { this.num(c.cache.dx); this.num(c.cache.dy); }
      this.ref(c.filters);
      this.ref(c.blend);
      this.ref(c.cache?.patches);
      this.children(c);
    }
  }
}
