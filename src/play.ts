// The display list of a converted Flash movie (a movie.json of swfkit/node/import) at any tick, as a pure function of
// the tick. Each tick the root moves one frame and every clip plays its own timeline, as Flash Player does. The frame
// scripts that the parser read statically (stop, play, gotoAndPlay, gotoAndStop on the clip or a named child, a
// choice between them by `random(n)`, and `this._visible = value`) act on the clips; nothing else of the scripts
// runs. A random number is a hash of the tick and of its place in the tick, so a tick always shows the same picture.
// Snapshots every SNAP ticks make random access cheap.
import { playRange, type BlendMode, type ColorTransform, type DocCharacter, type Filter, type Font, type FrameScript, type Matrix, type Motion, type PlaceOp, type Rect, type ScriptAction, type SwfDoc, type Timeline } from './format/doc';
import { IDENTITY } from './format/reader';
import { filterReach } from './filter';
import { bounds, IDENTITY_CX, motionTransform, mul, union, type Homography } from './geom';
import type { Pen } from './stroker';

/** A part of the bitmap of an object that Flash Player drew again after the bitmap was made: `box` in the local
 *  twips of the object, `dx` and `dy` the move of the object since the bitmap was made, at the tick of that draw. */
export interface CachePatch { box: Rect; dx: number; dy: number }

/** True when box `a` lies in box `b`. */
function inside(a: Rect, b: Rect): boolean {
  return a.xmin >= b.xmin && a.xmax <= b.xmax && a.ymin >= b.ymin && a.ymax <= b.ymax;
}

/** The whole stage px of a position in twips, as Flash Player has it (quarter px first). */
function stagePx(v: number): number {
  return Math.floor(Math.round(v / 5) / 4);
}

/** One object on a display list. Sprites carry their own playhead and children. */
export interface Instance {
  char: number;
  depth: number;
  matrix: Matrix;
  cx?: ColorTransform;
  /** Morph ratio 0..65535. */
  ratio: number;
  clip?: number;
  filters?: Filter[];
  blend?: BlendMode;
  name?: string;
  visible: boolean;
  /** A 3D motion tween under the perspective projection: local twips to parent twips. `matrix` then holds its
   *  tangent at the registration point. */
  persp?: Homography;
  /** A mod sets it on an object with `persp`: its flat picture takes the largest scale that its homography gives it,
   *  not the scale of the stage, so it is sharp where the tween brings it near. Flash Player does not do this. */
  sharp?: boolean;
  /** The place op that made this object ("frame:op" of the parent timeline). */
  key: string;
  /** Sprites: the 0-based frame shown. */
  frame: number;
  playing: boolean;
  children: Map<number, Instance>;
  /** The place op sets cacheAsBitmap. */
  bitmap?: boolean;
  /** An object with filters or cacheAsBitmap: Flash Player keeps a bitmap of it. `world` is its matrix in root twips
   *  when the bitmap was made, `dx` and `dy` say how far it moved since then (root twips; `cacheSnap` of geom.ts has
   *  the rule), `filters` names the filters of that time (`list` is the same list: a test by identity skips the
   *  JSON), `cx` is its colour transform, `w` and `h` are the size of its box in whole stage px. `patches`: the parts
   *  drawn again since then, oldest first. */
  cache?: { world: Matrix; dx: number; dy: number; filters: string; list: Filter[] | undefined; cx: ColorTransform | undefined; w: number; h: number; patches?: readonly CachePatch[] };
  /** The tick of the last change of the children of this object (an op of its timeline). */
  touched?: number;
  /** The tick of the last op that placed, replaced or moved this object. */
  dirty?: number;
  /** A replace or move of tick `dirty`: the object before it (its instance and matrix in the parent). */
  was?: { inst: Instance; matrix: Matrix };
}

/** Ticks between snapshots. */
const SNAP = 30;

function clone(i: Instance): Instance {
  const children = new Map<number, Instance>();
  for (const [d, c] of i.children) children.set(d, clone(c));
  return { ...i, children };
}

/** True when two colour transforms are the same (no transform is the identity). */
function sameCx(a: ColorTransform | undefined, b: ColorTransform | undefined): boolean {
  if (a === b) return true;
  const p = a ?? IDENTITY_CX, q = b ?? IDENTITY_CX;
  return p.rm === q.rm && p.gm === q.gm && p.bm === q.bm && p.am === q.am && p.ra === q.ra && p.ga === q.ga && p.ba === q.ba && p.aa === q.aa;
}

/** A placement as the timeline describes it, without playhead state. */
interface Placed { char: number; key: string; op: Omit<PlaceOp, 'op' | 'depth' | 'move'> }

export class SwfPlayer {
  private snaps: Instance[] = [];
  private cur: { tick: number; root: Instance } | null = null;
  /** Labels per timeline: character id (0 = root) to label to frame. */
  private labels = new Map<number, Map<string, number>>();
  /** Frame scripts per timeline and frame. */
  private scripts = new Map<number, Map<number, FrameScript>>();
  /** fl.motion tweens per timeline. */
  private motions = new Map<number, Motion[]>();
  /** The timeline state of the objects that a tween changed on the current tick (restored before the next step). */
  private tweened = new Map<Instance, Pick<Instance, 'matrix' | 'cx' | 'filters' | 'persp' | 'cache'>>();
  /** The movie has objects with filters or cacheAsBitmap. */
  private caching: boolean;
  private stills = new Map<number, Instance>();
  private projection: { focal: number; cx: number; cy: number };
  /** The tick that the player steps to, and the random numbers drawn in it. */
  private now = 0;
  private draws = 0;
  /** The pen of the lines (stroker.ts): `flash` as Flash Player. A mod can ask for `exact` (Mod.pen). */
  pen: Pen = 'flash';

  /**
   * `from` and `to` are 0-based root frames: tick 0 shows `from`, the root stops at `to`.
   * The root's own frame scripts do not run: the video drives the root.
   * `symbol`: play sprite `symbol` alone instead of the root, as Flash plays a clip placed on tick 0 (its scripts run,
   * it loops; `from` and `to` are not used).
   */
  constructor(readonly doc: SwfDoc, readonly from = 0, readonly to = doc.root.frames.length - 1, readonly symbol = 0) {
    const add = (id: number, tl: Timeline) => {
      const m = new Map<string, number>();
      tl.frames.forEach((f, i) => { if (f.label !== undefined) m.set(f.label, i); });
      this.labels.set(id, m);
    };
    add(0, doc.root);
    for (const c of Object.values(doc.characters)) if (c.kind === 'sprite') add(c.id, c.timeline);
    for (const [id, list] of Object.entries(doc.scripts)) this.scripts.set(Number(id), new Map(list.map((s) => [s.frame, s])));
    for (const [id, list] of Object.entries(doc.motions ?? {})) this.motions.set(Number(id), list);
    // Flash's default projection: a field of view of 55 degrees over the stage width, centred on the stage
    const p = doc.projection ?? { fov: 55, center: [doc.stage.width / 40, doc.stage.height / 40] };
    this.projection = { focal: doc.stage.width / 40 / Math.tan((p.fov * Math.PI) / 360), cx: p.center[0], cy: p.center[1] };
    const kept = (tl: Timeline) => tl.frames.some((f) => f.ops.some((o) => o.op === 'place' && (!!o.filters?.length || !!o.cache)));
    this.caching = kept(doc.root) || Object.values(doc.characters).some((c) => (c.kind === 'sprite' && kept(c.timeline)) || (c.kind === 'button' && c.records.some((r) => !!r.filters?.length)));
  }

  char(id: number): DocCharacter | undefined {
    return this.doc.characters[id];
  }

  /** Font `id`; undefined when character `id` is not a font. */
  font(id: number): Font | undefined {
    const f = this.doc.characters[id];
    return f?.kind === 'font' ? f : undefined;
  }

  private timeline(id: number): Timeline | undefined {
    if (id === 0) return this.doc.root;
    const c = this.doc.characters[id];
    return c?.kind === 'sprite' ? c.timeline : undefined;
  }

  /** The root at `tick` (ticks before 0 show tick 0). The result is shared: do not change it. */
  at(tick: number): Instance {
    const t = Math.max(0, Math.floor(tick));
    if (this.cur && this.cur.tick === t) return this.cur.root;
    this.untween();
    let root: Instance;
    let k: number;
    if (this.cur && this.cur.tick < t && t - this.cur.tick <= SNAP) {
      root = this.cur.root;
      k = this.cur.tick;
    } else {
      const s = Math.min(Math.floor(t / SNAP), this.snaps.length - 1);
      if (s < 0) {
        this.now = 0;
        this.draws = 0;
        root = this.newInstance(this.symbol, 0, '', { char: this.symbol, key: '', op: {} });
        if (this.symbol === 0) this.gotoFrame(root, this.from, true);
        else this.born(root);
        if (this.caching) this.caches(root, IDENTITY);
        this.snaps.push(clone(root));
        k = 0;
      } else {
        root = clone(this.snaps[s]!);
        k = s * SNAP;
      }
    }
    while (k < t) {
      this.now = k + 1;
      this.draws = 0;
      this.tick(root, this.symbol === 0);
      k++;
      if (this.caching) this.caches(root, IDENTITY);
      if (k % SNAP === 0 && this.snaps.length === k / SNAP) this.snaps.push(clone(root));
    }
    this.cur = { tick: t, root };
    if (this.motions.size) this.tween(root, IDENTITY);
    return root;
  }

  /** Updates the bitmap records (`cache`) of the objects in `i` after a tick; `world`: `i` in root twips. The rules
   *  are those of Flash Player and a test chart (docs/RENDERING.md):
   *  - An object whose box (with the pad of its filters) is all outside the stage has no bitmap. Its bitmap is made
   *    when it comes in.
   *  - Flash Player makes the bitmap again when the object is new, when its filters changed, when its matrix changed
   *    in more than its translation, or when the size of its box changed (a content change that moves an edge).
   *  - It also makes the bitmap again when the colour transform of the object changed (measured).
   *  - A content change that keeps the box draws only the changed part again: the rest of the bitmap keeps its
   *    place, and so does the record. The changed part is the box of each object that an op of the tick placed,
   *    replaced or moved (`dirt`). Flash Player draws it at the part of a px of that tick (its render matrix is new on each frame): the record keeps it as a patch.
   *  - A content change on a tick where the object goes to another whole stage px makes the bitmap again (measured).
   *  Returns true when the content of `i` changed on this tick. */
  private caches(i: Instance, world: Matrix): boolean {
    let changed = i.touched === this.now;
    for (const c of i.children.values()) {
      const keeps = !!c.filters?.length || !!c.bitmap;
      if (!keeps && !c.children.size) { if (c.touched === this.now) changed = true; continue; }
      const w = mul(world, c.matrix);
      const inner = c.children.size ? this.caches(c, w) : c.touched === this.now;
      if (inner) changed = true;
      c.cache = keeps ? this.record(c, w, inner) : undefined;
    }
    return changed;
  }

  /** The bitmap record of `c` (an object with filters or cacheAsBitmap) after a tick. `w`: its matrix in root twips.
   *  `inner`: its content changed on this tick. */
  private record(c: Instance, w: Matrix, inner: boolean): Instance['cache'] {
    const old = c.cache;
    const b = bounds(this, c.char, c, { a: w.a, b: w.b, c: w.c, d: w.d, tx: 0, ty: 0 }, 20, 20), st = this.doc.stage;
    // no bitmap for an object that is all outside the stage: left of it or above it. The box has the pad of the
    // filters that draw outside the object (an inner glow adds no pad). Flash Player also tests the right and the
    // bottom, against a limit that is not the stage size in the frames of the oracle
    const pad = filterReach(c.filters, 1, false) * 20;
    if (!b || b.xmax + pad + w.tx < st.x || b.ymax + pad + w.ty < st.y) return undefined;
    const bw = Math.ceil(b.xmax / 20) - Math.floor(b.xmin / 20), bh = Math.ceil(b.ymax / 20) - Math.floor(b.ymin / 20);
    const filters = old && old.list === c.filters ? old.filters : JSON.stringify(c.filters ?? null);
    const same = !!old && old.filters === filters && sameCx(old.cx, c.cx) && old.world.a === w.a && old.world.b === w.b && old.world.c === w.c && old.world.d === w.d && old.w === bw && old.h === bh;
    if (!old || !same || (inner && (stagePx(w.tx) !== stagePx(old.world.tx + old.dx) || stagePx(w.ty) !== stagePx(old.world.ty + old.dy)))) {
      return { world: w, dx: 0, dy: 0, filters, list: c.filters, cx: c.cx, w: bw, h: bh };
    }
    const dx = w.tx - old.world.tx, dy = w.ty - old.world.ty;
    const box = inner ? this.dirt(c, IDENTITY, null) : null;
    // a new patch hides the older ones inside its box
    const patches = box ? [...(old.patches ?? []).filter((p) => !inside(p.box, box)), { box, dx, dy }] : old.patches;
    if (old.list === c.filters && old.cx === c.cx && old.dx === dx && old.dy === dy && patches === old.patches) return old;
    return { world: old.world, dx, dy, filters, list: c.filters, cx: c.cx, w: bw, h: bh, ...(patches ? { patches } : {}) };
  }

  /** The box (in the twips of `m`) of the objects in `i` and below that an op of this tick placed, replaced or moved,
   *  joined to `box`. A removed object adds nothing: Flash Player does not draw its place again (stale px). */
  private dirt(i: Instance, m: Matrix, box: Rect | null): Rect | null {
    for (const c of i.children.values()) {
      const cm = mul(m, c.matrix);
      if (c.dirty === this.now) {
        box = union(box, bounds(this, c.char, c, cm, 20, 20));
        if (c.was) box = union(box, bounds(this, c.was.inst.char, c.was.inst, mul(m, c.was.matrix), 20, 20));
      } else if (c.children.size) box = this.dirt(c, cm, box);
    }
    return box;
  }

  /** Sets the objects that fl.motion tweens drive on this tick, in `i` and below. `world`: `i` in root twips. As
   *  AnimatorBase.processCurrentFrame: tween frame = timeline frame - start; after its last frame a target that the
   *  timeline still shows keeps the last frame. Once a script sets its transform, Flash no longer moves the target
   *  by the timeline: the tween starts from the matrix that placed it. */
  private tween(i: Instance, world: Matrix) {
    for (const mo of this.motions.get(i.char) ?? []) {
      if (i.frame < mo.start) continue;
      const c = [...i.children.values()].find((x) => x.name === mo.target);
      const end = mo.start + mo.duration - 1;
      if (!c) continue;
      const [kf, kn] = c.key.split(':').map(Number);
      if (i.frame > end && kf! > end) continue;
      const op = this.timeline(i.char)?.frames[kf!]?.ops[kn!];
      const place = op?.op === 'place' && op.matrix ? op.matrix : IDENTITY;
      const t = Math.min(i.frame - mo.start, mo.duration - 1);
      this.tweened.set(c, { matrix: c.matrix, cx: c.cx, filters: c.filters, persp: c.persp, cache: c.cache });
      // a script moves this object: its bitmap record of the timeline does not hold
      c.cache = undefined;
      const { matrix, persp } = motionTransform(mo, t, place, world, this.projection);
      c.matrix = matrix;
      c.persp = persp;
      if (mo.cx) c.cx = mo.cx[t];
      if (mo.filters) c.filters = mo.filters[t];
    }
    for (const c of i.children.values()) if (c.children.size) this.tween(c, mul(world, c.matrix));
  }

  /** Gives the tweened objects their timeline state back. */
  private untween() {
    for (const [c, s] of this.tweened) Object.assign(c, s);
    this.tweened.clear();
  }

  /** Sprite or button `char` as a new object (sprites on frame 0), for a symbol drawn without a playhead. Shared: do
   *  not change it. */
  still(char: number): Instance {
    let i = this.stills.get(char);
    if (!i) {
      this.now = 0;
      this.draws = 0;
      i = this.newInstance(char, 0, '', { char, key: '', op: {} });
      this.born(i);
      this.stills.set(char, i);
    }
    return i;
  }

  private newInstance(char: number, depth: number, key: string, p: Placed): Instance {
    const i: Instance = { char, depth, matrix: IDENTITY, ratio: 0, visible: true, key, frame: -1, playing: true, children: new Map(), touched: this.now, dirty: this.now };
    this.apply(i, p.op);
    return i;
  }

  private apply(i: Instance, op: Placed['op']) {
    if (op.matrix) i.matrix = op.matrix;
    if (op.cx) i.cx = op.cx;
    if (op.ratio !== undefined) i.ratio = op.ratio;
    if (op.clip !== undefined) i.clip = op.clip;
    if (op.filters) i.filters = op.filters;
    if (op.blend) i.blend = op.blend;
    if (op.cache !== undefined) i.bitmap = op.cache;
    if (op.name !== undefined) i.name = op.name;
    if (op.visible !== undefined) i.visible = op.visible;
  }

  /** A new object on frame 0 of its own timeline: runs its frame-0 script. A button gets the objects of its up state
   *  as children: they play as the children of a sprite do (Flash Player plays the clips of a button state). */
  private born(i: Instance) {
    const ch = this.doc.characters[i.char];
    if (ch?.kind === 'button') {
      ch.records.forEach((r, n) => {
        if (!r.states.includes('up')) return;
        const c = this.newInstance(r.char, r.depth, `up:${n}`, { char: r.char, key: '', op: { matrix: r.matrix, cx: r.cx, filters: r.filters, blend: r.blend } });
        i.children.set(r.depth, c);
        this.born(c);
      });
      return;
    }
    if (!this.timeline(i.char) || i.char === 0) return;
    this.gotoFrame(i, 0, true);
  }

  /** Applies the ops of one frame of `tl` to the children of `i` (the forward step). */
  private stepOps(i: Instance, tl: Timeline, f: number) {
    const frame = tl.frames[f];
    if (!frame) return;
    if (frame.ops.length) i.touched = this.now;
    frame.ops.forEach((o, n) => {
      if (o.op === 'remove') { i.children.delete(o.depth); return; }
      const old = i.children.get(o.depth);
      if (o.move && old) {
        if (o.char !== undefined && o.char !== old.char) {
          const repl = this.newInstance(o.char, o.depth, `${f}:${n}`, { char: o.char, key: '', op: { ...placedOf(old), ...o } });
          repl.was = { inst: old, matrix: old.matrix };
          old.was = undefined;
          i.children.set(o.depth, repl);
          this.born(repl);
        } else {
          const matrix = old.matrix;
          this.apply(old, o);
          old.dirty = this.now;
          old.was = { inst: old, matrix };
        }
        return;
      }
      if (o.char === undefined) return;
      const inst = this.newInstance(o.char, o.depth, `${f}:${n}`, { char: o.char, key: '', op: o });
      i.children.set(o.depth, inst);
      this.born(inst);
    });
  }

  /** The placements of `tl` at frame `f`, replayed from frame 0. */
  private placedAt(tl: Timeline, f: number): Map<number, Placed> {
    const m = new Map<number, Placed>();
    for (let k = 0; k <= f && k < tl.frames.length; k++) {
      tl.frames[k]!.ops.forEach((o, n) => {
        if (o.op === 'remove') { m.delete(o.depth); return; }
        const old = m.get(o.depth);
        if (o.move && old) {
          if (o.char !== undefined && o.char !== old.char) m.set(o.depth, { char: o.char, key: `${k}:${n}`, op: { ...old.op, ...o } });
          else old.op = { ...old.op, ...o };
          return;
        }
        if (o.char !== undefined) m.set(o.depth, { char: o.char, key: `${k}:${n}`, op: { ...o } });
      });
    }
    return m;
  }

  /**
   * Moves `i` to frame `f` of its timeline. The next frame applies its ops; any other frame rebuilds the list from
   * frame 0 and keeps each object that the same place op made (Flash keeps those across a loop). Runs the frame script.
   */
  private gotoFrame(i: Instance, f: number, runScript: boolean) {
    const tl = this.timeline(i.char);
    if (!tl || !tl.frames.length) return;
    const target = Math.max(0, Math.min(tl.frames.length - 1, f));
    if (target === i.frame) return;
    if (target === i.frame + 1) this.stepOps(i, tl, target);
    else {
      const want = this.placedAt(tl, target);
      const next = new Map<number, Instance>();
      for (const [d, p] of want) {
        const old = i.children.get(d);
        if (old && old.key === p.key && old.char === p.char) {
          this.apply(old, p.op);
          next.set(d, old);
        } else {
          const inst = this.newInstance(p.char, d, p.key, p);
          next.set(d, inst);
          this.born(inst);
        }
      }
      i.children = next;
      i.touched = this.now;
    }
    i.frame = target;
    if (runScript && i.char !== 0) this.runScript(i);
  }

  private runScript(i: Instance) {
    const s = this.scripts.get(i.char)?.get(i.frame);
    if (!s) return;
    for (const a of s.actions) this.act(i, a);
  }

  /** A whole number 0..n-1, as AS1/AS2 `random(n)`: the same for the same tick and draw. */
  private random(n: number): number {
    let h = Math.imul(this.now + 1, 0x9e3779b1) ^ Math.imul(++this.draws, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return Math.floor((((h ^ (h >>> 15)) >>> 0) / 4294967296) * n);
  }

  private act(self: Instance, a: ScriptAction) {
    if (a.call === 'random') {
      for (const x of this.random(a.n) === a.eq ? a.hit : a.miss) this.act(self, x);
      return;
    }
    if (a.call === 'visible') {
      self.visible = a.value;
      return;
    }
    let t: Instance | undefined = self;
    for (const name of a.target ? a.target.split('.') : []) {
      t = [...t.children.values()].find((c) => c.name === name);
      if (!t) return;
    }
    const frameOf = (x: number | string | undefined) => {
      if (typeof x === 'number') return x - 1;
      if (typeof x === 'string') return this.labels.get(t!.char)?.get(x);
      return undefined;
    };
    switch (a.call) {
      case 'stop': t.playing = false; break;
      case 'play': t.playing = true; break;
      case 'nextFrame': t.playing = false; this.gotoFrame(t, t.frame + 1, true); break;
      case 'prevFrame': t.playing = false; this.gotoFrame(t, t.frame - 1, true); break;
      case 'gotoAndPlay': case 'gotoAndStop': {
        const f = frameOf(a.frame);
        if (f === undefined) return;
        t.playing = a.call === 'gotoAndPlay';
        this.gotoFrame(t, f, true);
        break;
      }
    }
  }

  /** One tick of a clip (`root`: of the root, which stops at `to` and runs no frame script): its children that
   *  existed before the tick advance after it. */
  private tick(i: Instance, root: boolean) {
    const before = [...i.children.values()];
    if (root) {
      if (i.frame < this.to) this.gotoFrame(i, i.frame + 1, false);
    } else {
      const tl = this.timeline(i.char);
      if (tl && i.playing && tl.frames.length > 1) this.gotoFrame(i, i.frame + 1 >= tl.frames.length ? 0 : i.frame + 1, true);
    }
    for (const c of before) if (i.children.get(c.depth) === c) this.tick(c, false);
  }
}

function placedOf(i: Instance): Placed['op'] {
  return { matrix: i.matrix, cx: i.cx, ratio: i.ratio, clip: i.clip, filters: i.filters, blend: i.blend, name: i.name, visible: i.visible, cache: i.bitmap };
}

/**
 * The movie frame that clip time `t` (seconds) shows. A clip start written with 3 decimals (16.467 for frame 494 at
 * 30 fps) lands up to 0.015 frame early, so a time within 0.02 frame of a frame start counts as that frame.
 */
export function frameAt(t: number, fps: number): number {
  return Math.floor(t * fps + 0.02);
}

/** A player of a clip of root frames `from`..`to`: tick `offset` shows frame `from`. */
export interface ClipPlayback { player: SwfPlayer; from: number; to: number; offset: number }

/**
 * The playback of a clip that shows root frames `from`..`to` (default: the frames to play). The player starts at the
 * first frame to play (or at `from` when that is earlier) and the clip starts `offset` ticks in, so a clip of a later
 * part shows the objects as the whole movie plays them (a clip that loops keeps its phase across the cut).
 */
export function clipPlayback(doc: SwfDoc, from?: number, to?: number): ClipPlayback {
  const range = playRange(doc);
  const f = from ?? range.from, t = to ?? range.to;
  const origin = Math.min(range.from, f);
  return { player: new SwfPlayer(doc, origin, t), from: f, to: t, offset: f - origin };
}
