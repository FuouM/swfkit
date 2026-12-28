// The rules of tools/wide/check.ts: they compare the frames of a movie with those of its `wide` mod and find what goes
// wrong at the sides of a wider picture. The rules see only pixels, so they give places to look at, not proofs.

/** The frames of one tick, both in the box of the mods (RGB, top-down): the movie, and the movie with the mods. */
export interface Pair { plain: Uint8Array; wide: Uint8Array }
export interface Size { width: number; height: number }
/** A box in px of the frame, `x1` and `y1` outside. */
export interface Area { x0: number; y0: number; x1: number; y1: number }

export const RULES = {
  pop: 'the side changes at one tick and the picture beside it does not (an object that comes or goes inside the wider picture)',
  flash: 'the side is another picture for one tick',
  empty: 'the art ends in a straight cut inside the frame, with black or the colour of the stage beyond it',
  seam: 'a long straight upright or level edge in the side or at the edge of the old picture (art that ends in a cut)',
  line: 'the outermost row or column of pixels has another colour than the ones beside it (a gap thinner than a pixel, or art that stops just before the edge)',
  still: 'the picture moves and the side does not',
  changed: 'the mods change the old picture itself',
} as const;
export type Rule = keyof typeof RULES;
export type SideName = 'left' | 'right' | 'top' | 'bottom';

export interface Finding { rule: Rule; side: SideName | 'picture'; from: number; to: number; /** The worst tick. */ at: number; score: number; /** `seam`: its x or y in px of the frame. */ line?: number }

/** The score from which a rule reports a tick (a part of the side: 0..1). */
const LEVEL: Record<Rule, number> = { pop: 0.15, flash: 0.1, empty: 0.15, seam: 0.4, line: 0.35, still: 0.5, changed: 0.12 };
/** Cells of about this many px. */
const CELL = 10;
/** A cell changed when its mean difference is more than this (0..255). */
const CHANGED = 10;
/** Two pixels are the same when no channel differs by more than this. */
const SAME = 24;
/** Findings of one rule and side with at most this many ticks between them are one. */
const GAP = 3;
/** The ticks of the `still` rule. */
const STILL = 15;
/** The ticks for which a line stays at the edge before the `line` rule reports it: what passes by is gone sooner. */
const LINE = 3;
const SIDES: readonly SideName[] = ['left', 'right', 'top', 'bottom'];

const pixelDiff = (a: Uint8Array, i: number, b: ArrayLike<number>, j: number) =>
  Math.max(Math.abs(a[i]! - b[j]!), Math.abs(a[i + 1]! - b[j + 1]!), Math.abs(a[i + 2]! - b[j + 2]!));

/** The part of the frames that shows the picture of the movie: there the two frames of most ticks are the same. The bars
 *  and frames of the movie, which the mod removes, are outside it. */
export class PictureFinder {
  private cols: Float64Array;
  private rows: Float64Array;
  constructor(readonly size: Size) {
    this.cols = new Float64Array(size.width);
    this.rows = new Float64Array(size.height);
  }

  add({ plain, wide }: Pair) {
    const { width, height } = this.size;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 3;
        if (pixelDiff(plain, i, wide, i) > SAME) continue;
        if (y > height * 0.25 && y < height * 0.75) this.cols[x]!++;
        if (x > width * 0.3 && x < width * 0.7) this.rows[y]!++;
      }
    }
  }

  picture(): Area {
    const run = (v: Float64Array): [number, number] => {
      const mid = v.length >> 1, part = [...v.subarray(Math.floor(mid * 0.8), Math.ceil(mid * 1.2))].sort((a, b) => a - b);
      const least = part[part.length >> 1]! * 0.7;
      let a = mid, b = mid;
      while (a > 0 && v[a - 1]! >= least) a--;
      while (b < v.length && v[b]! >= least) b++;
      return [a, b];
    };
    const [x0, x1] = run(this.cols), [y0, y1] = run(this.rows);
    return { x0, y0, x1, y1 };
  }
}

interface Side { name: SideName; area: Area; /** The part of the picture beside it, as wide as the side. */ near: Area }

/** The sides that the mod adds round `p`. Sides of 2 px or less are left out. */
export function sidesOf(size: Size, p: Area): Side[] {
  const all: Side[] = [
    { name: 'left', area: { ...p, x0: 0, x1: p.x0 }, near: { ...p, x1: Math.min(p.x1, p.x0 * 2) } },
    { name: 'right', area: { ...p, x0: p.x1, x1: size.width }, near: { ...p, x0: Math.max(p.x0, 2 * p.x1 - size.width) } },
    { name: 'top', area: { ...p, y0: 0, y1: p.y0 }, near: { ...p, y1: Math.min(p.y1, p.y0 * 2) } },
    { name: 'bottom', area: { ...p, y0: p.y1, y1: size.height }, near: { ...p, y0: Math.max(p.y0, 2 * p.y1 - size.height) } },
  ];
  return all.filter(({ area: a }) => a.x1 - a.x0 > 2 && a.y1 - a.y0 > 2);
}

function cells(a: Area): Area[] {
  const nx = Math.max(1, Math.round((a.x1 - a.x0) / CELL)), ny = Math.max(1, Math.round((a.y1 - a.y0) / CELL));
  const out: Area[] = [];
  const at = (v0: number, v1: number, i: number, n: number) => Math.round(v0 + ((v1 - v0) * i) / n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push({ x0: at(a.x0, a.x1, i, nx), x1: at(a.x0, a.x1, i + 1, nx), y0: at(a.y0, a.y1, j, ny), y1: at(a.y0, a.y1, j + 1, ny) });
  return out;
}

const share = <T>(list: readonly T[], test: (v: T, i: number) => boolean) => (list.length ? list.filter(test).length / list.length : 0);

/** Checks the ticks of one box in order. `background`: the stage colour of the movie. */
export class Checker {
  private sides: { side: Side; cells: Area[]; near: Area[] }[];
  private middle: Area[];
  private last: { tick: number; wide: Uint8Array }[] = [];
  private moves = new Map<SideName, { near: number; side: number }[]>();
  private lines = new Map<SideName, number>();
  private open = new Map<string, Finding>();
  readonly findings: Finding[] = [];

  constructor(readonly size: Size, readonly picture: Area, readonly background: readonly [number, number, number]) {
    this.sides = sidesOf(size, picture).map((side) => ({ side, cells: cells(side.area), near: cells(side.near) }));
    this.middle = cells(picture);
  }

  private diff(a: Uint8Array, b: Uint8Array, c: Area): number {
    let sum = 0;
    for (let y = c.y0; y < c.y1; y++) {
      const e = (y * this.size.width + c.x1) * 3;
      for (let i = (y * this.size.width + c.x0) * 3; i < e; i++) sum += Math.abs(a[i]! - b[i]!);
    }
    return sum / ((c.x1 - c.x0) * (c.y1 - c.y0) * 3);
  }

  private report(rule: Rule, side: Finding['side'], tick: number, score: number, line?: number) {
    if (score < LEVEL[rule]) return;
    // a seam that moves is one finding while it moves slowly
    const key = `${rule}:${side}`, f = this.open.get(key);
    if (f && tick - f.to <= GAP + 1 && (line === undefined || Math.abs(line - f.line!) <= 3)) {
      f.to = tick;
      if (score > f.score) { f.score = score; f.at = tick; }
      return;
    }
    const n: Finding = { rule, side, from: tick, to: tick, at: tick, score, line };
    this.open.set(key, n);
    this.findings.push(n);
  }

  /** The lines across the side that start black (or in the stage colour) at the edge of the frame and stop being so at
   *  the same place, in a hard step: the largest part of the side with one such place (3 px wide). */
  private gap(px: Uint8Array, { name, area, near }: Side): number {
    const upright = name === 'left' || name === 'right', back = name === 'right' || name === 'bottom', { width } = this.size;
    const [u0, u1, v0, v1] = upright ? [area.x0, area.x1, area.y0, area.y1] : [area.y0, area.y1, area.x0, area.x1];
    // the place may lie some px inside the old picture
    const depth = u1 - u0 + Math.min(4, upright ? near.x1 - near.x0 : near.y1 - near.y0), ends = new Array<number>(depth + 2).fill(0);
    const at = (k: number, v: number) => { const u = back ? u1 - 1 - k : u0 + k; return (upright ? v * width + u : u * width + v) * 3; };
    for (let v = v0; v < v1; v++) {
      const first = at(0, v), black = px[first]! + px[first + 1]! + px[first + 2]! < 12;
      if (!black && pixelDiff(px, first, this.background, 0) > 3) continue;
      let k = 1;
      while (k < depth && pixelDiff(px, at(k, v), px, first) <= 3) k++;
      if (k < depth && pixelDiff(px, at(Math.min(k + 1, depth - 1), v), px, first) > SAME) ends[k]!++;
    }
    let most = 0;
    for (let k = 1; k < ends.length; k++) most = Math.max(most, ends[k - 1]! + ends[k]! + (ends[k + 1] ?? 0));
    return most / (v1 - v0);
  }

  /** The longest straight edge between two columns (or rows) of the side: its part of the side and its place. */
  private seam(px: Uint8Array, { name, area }: Side): { score: number; line: number } {
    const upright = name === 'left' || name === 'right', { width, height } = this.size;
    const [u0, u1, v0, v1, limit] = upright ? [area.x0, area.x1, area.y0, area.y1, width] : [area.y0, area.y1, area.x0, area.x1, height];
    const at = (u: number, v: number) => (upright ? v * width + u : u * width + v) * 3;
    let score = 0, line = -1;
    for (let u = Math.max(1, u0 - 2); u < Math.min(limit - 2, u1 + 2); u++) {
      let run = 0, best = 0;
      for (let v = v0; v < v1; v++) {
        const a = at(u, v), b = at(u + 1, v);
        const edge = pixelDiff(px, a, px, b) > SAME && pixelDiff(px, at(u - 1, v), px, a) < 8 && pixelDiff(px, b, px, at(u + 2, v)) < 8;
        run = edge ? run + 1 : 0;
        best = Math.max(best, run);
      }
      if (best / (v1 - v0) > score) { score = best / (v1 - v0); line = u + 1; }
    }
    return { score, line };
  }

  /** The part of the edge of the frame whose outermost pixel differs from the next one, where the next two are the same. */
  private line(px: Uint8Array, name: SideName): number {
    const { width, height } = this.size, upright = name === 'left' || name === 'right';
    const long = upright ? height : width, last = (upright ? width : height) - 1, back = name === 'right' || name === 'bottom';
    const at = (k: number, v: number) => { const u = back ? last - k : k; return (upright ? v * width + u : u * width + v) * 3; };
    let n = 0;
    for (let v = 0; v < long; v++) if (pixelDiff(px, at(0, v), px, at(1, v)) > 8 && pixelDiff(px, at(1, v), px, at(2, v)) <= 2) n++;
    return n / long;
  }

  /** The next tick. The frames may be used again by the caller after `add` returns. */
  add(tick: number, pair: Pair) {
    const wide = pair.wide.slice();
    this.report('changed', 'picture', tick, share(this.middle, (c) => this.diff(pair.plain, wide, c) > CHANGED * 2));
    for (const { side } of this.sides) {
      this.report('empty', side.name, tick, this.gap(wide, side));
      const s = this.seam(wide, side);
      this.report('seam', side.name, tick, s.score, s.line);
    }
    for (const name of SIDES) {
      const score = this.line(wide, name), held = score < LEVEL.line ? 0 : (this.lines.get(name) ?? 0) + 1;
      this.lines.set(name, held);
      if (held >= LINE) this.report('line', name, tick, score);
    }
    this.last.push({ tick, wide });
    const [p0, p1, p2] = this.last;
    if (p0 && p1 && p1.tick === p0.tick + 1) this.motion(p0.wide, p1, p2?.wide);
    if (this.last.length === 3) this.last.shift();
  }

  /** The rules of the change from `a` to `b` (`next`: the frame after `b`). */
  private motion(a: Uint8Array, b: { tick: number; wide: Uint8Array }, next: Uint8Array | undefined) {
    if (!next) return;
    const middle = share(this.middle, (c) => this.diff(a, b.wide, c) > CHANGED);
    for (const { side, cells: own, near } of this.sides) {
      const beside = share(near, (c) => this.diff(a, b.wide, c) > CHANGED), quiet = 1 - Math.max(middle, beside);
      const step = own.map((c) => this.diff(a, b.wide, c));
      // a step: the cell changes at this tick more than at the next
      this.report('pop', side.name, b.tick, share(own, (c, i) => step[i]! > CHANGED * 2 && this.diff(b.wide, next, c) < step[i]! / 3) * quiet ** 2);
      this.report('flash', side.name, b.tick, share(own, (c, i) => step[i]! > CHANGED * 2 && this.diff(a, next, c) < step[i]! / 5) * quiet ** 2);
      const m = this.moves.get(side.name) ?? [];
      this.moves.set(side.name, m);
      m.push({ near: beside, side: share(step, (d) => d > 1) });
      if (m.length > STILL) m.shift();
      if (m.length === STILL && m.every((v) => v.side < 0.05)) this.report('still', side.name, b.tick, share(m, (v) => v.near > 0.3));
    }
  }
}
