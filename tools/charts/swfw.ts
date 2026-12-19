// A small SWF writer for test charts: movies made to measure one rule of the Flash Player rasteriser at a time.
// Twips everywhere (20 to a px). Shapes are DefineShape4, so a line has caps, joins and pixel hinting.
import { deflateSync } from 'node:zlib';

export class Bits {
  private readonly bits: number[] = [];
  u(v: number, n: number) { for (let i = n - 1; i >= 0; i--) this.bits.push(Math.floor(v / 2 ** i) % 2); return this; }
  s(v: number, n: number) { return this.u(v < 0 ? v + 2 ** n : v, n); }
  bytes(): number[] {
    const b = [...this.bits];
    while (b.length % 8) b.push(0);
    const out: number[] = [];
    for (let i = 0; i < b.length; i += 8) out.push(b.slice(i, i + 8).reduce((a, x) => a * 2 + x, 0));
    return out;
  }
}

/** Bits a signed value needs. */
const sbits = (...v: number[]) => Math.max(...v.map((x) => (x === 0 ? 0 : Math.floor(Math.log2(Math.abs(x))) + 2)), 1);

export const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
export const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];

export function rect(xmin: number, ymin: number, xmax: number, ymax: number, b = new Bits()): Bits {
  const n = sbits(xmin, ymin, xmax, ymax);
  return b.u(n, 5).s(xmin, n).s(xmax, n).s(ymin, n).s(ymax, n);
}

export interface Mat { tx: number; ty: number; sx?: number; sy?: number; r0?: number; r1?: number }

/** A MATRIX: scale and skew are 16.16 fixed numbers. */
export function matrix(m: Mat): number[] {
  const b = new Bits();
  const fx = (v: number) => Math.round(v * 65536);
  if (m.sx !== undefined || m.sy !== undefined) {
    const sx = fx(m.sx ?? 1), sy = fx(m.sy ?? 1), n = sbits(sx, sy);
    b.u(1, 1).u(n, 5).s(sx, n).s(sy, n);
  } else b.u(0, 1);
  if (m.r0 !== undefined || m.r1 !== undefined) {
    const r0 = fx(m.r0 ?? 0), r1 = fx(m.r1 ?? 0), n = sbits(r0, r1);
    b.u(1, 1).u(n, 5).s(r0, n).s(r1, n);
  } else b.u(0, 1);
  const n = sbits(m.tx, m.ty);
  b.u(n, 5).s(m.tx, n).s(m.ty, n);
  return b.bytes();
}

export type Cap = 'round' | 'none' | 'square';
export type Join = 'round' | 'bevel' | 'miter';
export interface Line { width: number; cap?: Cap; join?: Join; miter?: number; hint?: boolean; color?: number[] }
/** One path: `fill` and `line` are 1-based style numbers (0: none). `pts`: [x, y] line to, [cx, cy, x, y] curve to. */
export interface Path { fill: number; line: number; from: [number, number]; pts: number[][] }
/** A gradient fill: `kind` 0x10 linear, 0x12 radial, 0x13 focal. `spread` 0 pad, 1 reflect, 2 repeat. `focal` is
 *  -1..1. A stop is [ratio, r, g, b, a]. */
export interface Gradient { kind: number; m: Mat; stops: number[][]; spread?: number; linearRgb?: boolean; focal?: number }
/** A bitmap fill: `m` maps bitmap px to twips (scale 20 is 1 px for a px). `repeat` false clips to the edge px. */
export interface BitmapFill { bitmap: number; m: Mat; repeat?: boolean; smooth?: boolean }
export type Fill = number[] | Gradient | BitmapFill;
export interface ShapeDef { fills: Fill[]; lines: Line[]; paths: Path[] }

const CAP: Record<Cap, number> = { round: 0, none: 1, square: 2 };
const JOIN: Record<Join, number> = { round: 0, bevel: 1, miter: 2 };

export class Movie {
  private readonly tags: number[] = [];
  private next = 1;
  frames = 0;
  constructor(readonly width: number, readonly height: number, readonly fps: number, readonly background: number[]) {}

  private static tag(code: number, body: number[]): number[] { return [...u16((code << 6) | 0x3f), ...u32(body.length), ...body]; }
  add(code: number, body: number[]) { this.tags.push(...Movie.tag(code, body)); }

  /** DefineBitsLossless2 from straight RGBA bytes. Returns the character id. */
  bitmap(w: number, h: number, rgba: Uint8Array): number {
    const id = this.next++, argb = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const a = rgba[i * 4 + 3]!;
      argb[i * 4] = a;
      for (let c = 0; c < 3; c++) argb[i * 4 + 1 + c] = Math.round((rgba[i * 4 + c]! * a) / 255);
    }
    this.add(36, [...u16(id), 5, ...u16(w), ...u16(h), ...deflateSync(argb)]);
    return id;
  }

  /** DefineBitsJPEG2 from the bytes of a JPEG file. Returns the character id. */
  jpeg(data: Uint8Array): number {
    const id = this.next++;
    this.add(21, [...u16(id), ...data]);
    return id;
  }

  /** DefineShape4. Returns the character id. */
  shape(s: ShapeDef): number {
    const id = this.next++;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, far = 0;
    for (const p of s.paths) {
      if (p.line) far = Math.max(far, s.lines[p.line - 1]!.width);
      const grow = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
      grow(...p.from);
      for (const q of p.pts) { grow(q[0]!, q[1]!); if (q.length === 4) grow(q[2]!, q[3]!); }
    }
    const body = [...u16(id), ...rect(x0 - far, y0 - far, x1 + far, y1 + far).bytes(), ...rect(x0, y0, x1, y1).bytes(), 0x01];
    body.push(s.fills.length);
    for (const c of s.fills) {
      if (Array.isArray(c)) { body.push(0x00, c[0]!, c[1]!, c[2]!, c[3] ?? 255); continue; }
      if ('bitmap' in c) { body.push((c.repeat ? 0x40 : 0x41) + (c.smooth === false ? 2 : 0), ...u16(c.bitmap), ...matrix(c.m)); continue; }
      body.push(c.kind, ...matrix(c.m), ((c.spread ?? 0) << 6) | ((c.linearRgb ? 1 : 0) << 4) | c.stops.length);
      for (const s of c.stops) body.push(s[0]!, s[1]!, s[2]!, s[3]!, s[4] ?? 255);
      if (c.kind === 0x13) body.push(...u16(Math.round((c.focal ?? 0) * 256) & 0xffff));
    }
    body.push(s.lines.length);
    for (const l of s.lines) {
      const join = l.join ?? 'round', cap = l.cap ?? 'round';
      const b = new Bits().u(CAP[cap], 2).u(JOIN[join], 2).u(0, 1).u(0, 1).u(0, 1).u(l.hint ? 1 : 0, 1).u(0, 5).u(0, 1).u(CAP[cap], 2);
      body.push(...u16(l.width), ...b.bytes());
      if (join === 'miter') body.push(...u16(Math.round((l.miter ?? 3) * 256)));
      const c = l.color ?? [255, 255, 255, 255];
      body.push(c[0]!, c[1]!, c[2]!, c[3] ?? 255);
    }
    const fb = s.fills.length ? s.fills.length.toString(2).length : 0, lb = s.lines.length ? s.lines.length.toString(2).length : 0;
    const b = new Bits().u(fb, 4).u(lb, 4);
    for (const p of s.paths) {
      const n = sbits(...p.from);
      // style change: move to, fill 0 off, fill 1, line
      b.u(0, 1).u(0, 1).u(1, 1).u(1, 1).u(1, 1).u(1, 1).u(n, 5).s(p.from[0], n).s(p.from[1], n).u(0, fb).u(p.fill, fb).u(p.line, lb);
      let [x, y] = p.from;
      for (const q of p.pts) {
        if (q.length === 2) {
          const dx = q[0]! - x, dy = q[1]! - y, k = Math.max(sbits(dx, dy), 2);
          b.u(1, 1).u(1, 1).u(k - 2, 4).u(1, 1).s(dx, k).s(dy, k);
          x = q[0]!; y = q[1]!;
        } else {
          const cx = q[0]! - x, cy = q[1]! - y, ax = q[2]! - q[0]!, ay = q[3]! - q[1]!, k = Math.max(sbits(cx, cy, ax, ay), 2);
          b.u(1, 1).u(0, 1).u(k - 2, 4).s(cx, k).s(cy, k).s(ax, k).s(ay, k);
          x = q[2]!; y = q[3]!;
        }
      }
    }
    b.u(0, 6);
    body.push(...b.bytes());
    this.add(83, body);
    return id;
  }

  /** DefineSprite of one frame with these placements (`filters`: PlaceObject3 with a filter list; `alpha`: a colour
   *  transform that multiplies alpha by alpha / 256; `blend`: the blend mode number, 2 is layer). Returns the
   *  character id. */
  sprite(places: { id: number; m: Mat; filters?: number[][]; alpha?: number; blend?: number; cx?: number[] }[]): number {
    const id = this.next++;
    const body = [...u16(id), ...u16(1)];
    places.forEach((p, i) => {
      const cx = p.cx ? new Bits().u(1, 1).u(1, 1).u(10, 4).s(p.cx[0]!, 10).s(p.cx[1]!, 10).s(p.cx[2]!, 10).s(p.cx[3]!, 10).s(p.cx[4]!, 10).s(p.cx[5]!, 10).s(p.cx[6]!, 10).s(p.cx[7]!, 10).bytes() : p.alpha === undefined ? [] : new Bits().u(0, 1).u(1, 1).u(10, 4).s(256, 10).s(256, 10).s(256, 10).s(p.alpha, 10).bytes();
      const f1 = 0x06 | (cx.length ? 0x08 : 0);
      if (p.filters || p.blend !== undefined) {
        body.push(...Movie.tag(70, [f1, (p.filters ? 0x01 : 0) | (p.blend !== undefined ? 0x02 : 0), ...u16(i + 1), ...u16(p.id), ...matrix(p.m), ...cx,
          ...(p.filters ? [p.filters.length, ...p.filters.flat()] : []), ...(p.blend !== undefined ? [p.blend] : [])]));
      } else body.push(...Movie.tag(26, [f1, ...u16(i + 1), ...u16(p.id), ...matrix(p.m), ...cx]));
    });
    body.push(...u16(1 << 6), 0, 0);
    this.add(39, body);
    return id;
  }

  /** DefineSprite with a timeline. Each frame is a list of ops on depths: a new placement (`id`), a move (no `id`:
   *  the matrix only) or a removal. `cache`: cacheAsBitmap (PlaceObject3). `alpha`: a colour transform that
   *  multiplies alpha by alpha / 256. Returns the character id. */
  timeline(frames: { depth: number; id?: number; m?: Mat; filters?: number[][]; cache?: boolean; remove?: boolean; alpha?: number }[][]): number {
    const id = this.next++;
    const body = [...u16(id), ...u16(frames.length)];
    for (const ops of frames) {
      for (const p of ops) {
        const cx = p.alpha === undefined ? [] : new Bits().u(0, 1).u(1, 1).u(10, 4).s(256, 10).s(256, 10).s(256, 10).s(p.alpha, 10).bytes();
        const fc = cx.length ? 0x08 : 0;
        if (p.remove) body.push(...Movie.tag(28, u16(p.depth)));
        else if (p.id === undefined) body.push(...Movie.tag(26, [0x05 | fc, ...u16(p.depth), ...matrix(p.m!), ...cx]));
        else if (p.filters || p.cache) {
          body.push(...Movie.tag(70, [0x06 | fc, (p.filters ? 0x01 : 0) | (p.cache ? 0x04 : 0), ...u16(p.depth), ...u16(p.id), ...matrix(p.m!), ...cx,
            ...(p.filters ? [p.filters.length, ...p.filters.flat()] : []), ...(p.cache ? [1] : [])]));
        } else body.push(...Movie.tag(26, [0x06 | fc, ...u16(p.depth), ...u16(p.id), ...matrix(p.m!), ...cx]));
      }
      body.push(...u16(1 << 6));
    }
    body.push(0, 0);
    this.add(39, body);
    return id;
  }

  /** `n` root frames that show character `id` alone, placed once (a sprite plays its own timeline). */
  hold(id: number, n: number) {
    this.add(26, [0x06, ...u16(1), ...u16(id), ...matrix({ tx: 0, ty: 0 })]);
    for (let i = 0; i < n; i++) this.tags.push(...u16(1 << 6));
    this.frames += n;
  }

  /** One root frame that shows character `id` alone. */
  frame(id: number) {
    if (this.frames) this.add(28, u16(1));
    this.add(26, [0x06, ...u16(1), ...u16(id), ...matrix({ tx: 0, ty: 0 })]);
    this.tags.push(...u16(1 << 6));
    this.frames++;
  }

  bytes(): Uint8Array {
    const head = [0x46, 0x57, 0x53, 10, 0, 0, 0, 0, ...rect(0, 0, this.width * 20, this.height * 20).bytes(), ...u16(Math.round(this.fps * 256)), ...u16(this.frames)];
    const pre = [...Movie.tag(69, [0, 0, 0, 0]), ...Movie.tag(9, this.background)];
    const out = Uint8Array.from([...head, ...pre, ...this.tags, 0, 0]);
    new DataView(out.buffer).setUint32(4, out.length, true);
    return out;
  }
}

const fixed = (v: number) => u32(Math.round(v * 65536) >>> 0);
const fixed8 = (v: number) => u16(Math.round(v * 256));
/** Filter records of a PlaceObject3 filter list. */
export const blurFilter = (bx: number, by: number, passes = 1): number[] => [1, ...fixed(bx), ...fixed(by), passes << 3];
export const glowFilter = (color: number[], bx: number, by: number, strength: number, o: { passes?: number; inner?: boolean; knockout?: boolean } = {}): number[] =>
  [2, color[0]!, color[1]!, color[2]!, color[3] ?? 255, ...fixed(bx), ...fixed(by), ...fixed8(strength), (o.inner ? 0x80 : 0) | (o.knockout ? 0x40 : 0) | 0x20 | (o.passes ?? 1)];
export const shadowFilter = (color: number[], bx: number, by: number, angle: number, distance: number, strength: number, o: { passes?: number; inner?: boolean; knockout?: boolean } = {}): number[] =>
  [0, color[0]!, color[1]!, color[2]!, color[3] ?? 255, ...fixed(bx), ...fixed(by), ...fixed(angle), ...fixed(distance), ...fixed8(strength), (o.inner ? 0x80 : 0) | (o.knockout ? 0x40 : 0) | 0x20 | (o.passes ?? 1)];
