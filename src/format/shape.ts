// Shapes (DefineShape 1-4) and morph shapes (DefineMorphShape 1-2): styles, edge records and the draw paths that swfkit draws.
// SWF edges carry a fill on each side (fill0 left, fill1 right). drawPaths() joins the edges of each fill into closed
// contours, so the engine fills each path with the even-odd rule and strokes each line path as it is.
import { Reader, SwfError, type Matrix, type Rect, type Rgba } from './reader.ts';

export type Spread = 'pad' | 'reflect' | 'repeat';

export interface GradientStop { ratio: number; color: Rgba }

export type FillStyle =
  | { type: 'solid'; color: Rgba }
  | { type: 'linear' | 'radial'; matrix: Matrix; stops: GradientStop[]; spread: Spread; linearRgb: boolean }
  | { type: 'focal'; matrix: Matrix; stops: GradientStop[]; spread: Spread; linearRgb: boolean; focal: number }
  | { type: 'bitmap'; bitmap: number; matrix: Matrix; repeat: boolean; smooth: boolean };

export type Cap = 'round' | 'none' | 'square';
export type Join = 'round' | 'bevel' | 'miter';

export interface LineStyle {
  /** Twips. */
  width: number;
  color: Rgba;
  /** A gradient or bitmap stroke (LINESTYLE2 with a fill). */
  fill?: FillStyle;
  startCap: Cap;
  endCap: Cap;
  join: Join;
  miter: number;
  /** The width does not scale with the matrix in this direction. */
  noHScale: boolean;
  noVScale: boolean;
  pixelHinting: boolean;
  noClose: boolean;
}

/**
 * A path as a flat list of commands in twips: `0 x y` move, `1 x y` line, `2 cx cy x y` quadratic curve.
 * Fill paths are closed contours.
 */
export type PathData = number[];

export type DrawPath = { kind: 'fill'; style: number; path: PathData } | { kind: 'line'; style: number; path: PathData };

export interface Shape {
  kind: 'shape';
  id: number;
  bounds: Rect;
  /** Style tables, shared by all paths; DrawPath.style indexes them. */
  fills: FillStyle[];
  lines: LineStyle[];
  /** In draw order. */
  paths: DrawPath[];
}

/** A morph shape: the start and end of each path have the same commands; the engine blends them by the place ratio. */
export interface MorphShape {
  kind: 'morph';
  id: number;
  startBounds: Rect;
  endBounds: Rect;
  fills: { start: FillStyle; end: FillStyle }[];
  lines: { start: LineStyle; end: LineStyle }[];
  paths: (DrawPath & { end: PathData })[];
}

const CAPS: Cap[] = ['round', 'none', 'square'];
const JOINS: Join[] = ['round', 'bevel', 'miter'];
/** The spread modes in the order of their SWF code (also the code of the `spread` uniform of the GPU renderer). */
export const SPREADS: readonly Spread[] = ['pad', 'reflect', 'repeat'];

function styleCount(r: Reader, extended: boolean): number {
  const n = r.u8();
  return n === 0xff && extended ? r.u16() : n;
}

function gradient(r: Reader, alpha: boolean): { stops: GradientStop[]; spread: Spread; linearRgb: boolean } {
  r.align();
  const spread = SPREADS[r.ub(2)] ?? 'pad';
  const interp = r.ub(2);
  const n = r.ub(4);
  const stops: GradientStop[] = [];
  for (let i = 0; i < n; i++) stops.push({ ratio: r.u8(), color: alpha ? r.rgba() : r.rgb() });
  return { stops, spread, linearRgb: interp === 1 };
}

/** One FILLSTYLE. `version` is the DefineShape version (1-4). */
function readFill(r: Reader, version: number): FillStyle {
  const type = r.u8();
  const alpha = version >= 3;
  if (type === 0x00) return { type: 'solid', color: alpha ? r.rgba() : r.rgb() };
  if (type === 0x10 || type === 0x12 || type === 0x13) {
    const matrix = r.matrix();
    const g = gradient(r, alpha);
    if (type === 0x13) return { type: 'focal', matrix, ...g, focal: r.fixed8() };
    return { type: type === 0x10 ? 'linear' : 'radial', matrix, ...g };
  }
  if (type >= 0x40 && type <= 0x43) {
    const bitmap = r.u16();
    const matrix = r.matrix();
    return { type: 'bitmap', bitmap, matrix, repeat: type === 0x40 || type === 0x42, smooth: type < 0x42 };
  }
  throw new SwfError(`unknown fill style type 0x${type.toString(16)}`);
}

function plainLine(width: number, color: Rgba): LineStyle {
  return { width, color, startCap: 'round', endCap: 'round', join: 'round', miter: 3, noHScale: false, noVScale: false, pixelHinting: false, noClose: false };
}

/** The flags of a LINESTYLE2 up to its miter limit: the part that DefineShape4 and DefineMorphShape2 lines share. */
function lineFlags(r: Reader) {
  const startCap = CAPS[r.ub(2)] ?? 'round';
  const join = JOINS[r.ub(2)] ?? 'round';
  const hasFill = r.flag();
  const noHScale = r.flag(), noVScale = r.flag(), pixelHinting = r.flag();
  r.ub(5);
  const noClose = r.flag();
  const endCap = CAPS[r.ub(2)] ?? 'round';
  const miter = join === 'miter' ? r.fixed8() : 3;
  return { hasFill, style: { startCap, endCap, join, miter, noHScale, noVScale, pixelHinting, noClose } };
}

/** One LINESTYLE (version 1-3) or LINESTYLE2 (version 4). */
function readLine(r: Reader, version: number): LineStyle {
  const width = r.u16();
  if (version < 4) return plainLine(width, version >= 3 ? r.rgba() : r.rgb());
  const { hasFill, style } = lineFlags(r);
  let color: Rgba = [0, 0, 0, 255];
  let fill: FillStyle | undefined;
  if (hasFill) {
    fill = readFill(r, 4);
    if (fill.type === 'solid') { color = fill.color; fill = undefined; }
  } else color = r.rgba();
  return { width, color, fill, ...style };
}

function readStyles(r: Reader, version: number): { fills: FillStyle[]; lines: LineStyle[] } {
  const fills: FillStyle[] = [];
  const nf = styleCount(r, version >= 2);
  for (let i = 0; i < nf; i++) fills.push(readFill(r, version));
  const lines: LineStyle[] = [];
  const nl = styleCount(r, version >= 2);
  for (let i = 0; i < nl; i++) lines.push(readLine(r, version));
  return { fills, lines };
}

/** A shape record: a style change or an edge (deltas in twips). */
export type ShapeRecord =
  | { t: 'style'; moveTo?: [number, number]; fill0?: number; fill1?: number; line?: number; styles?: { fills: FillStyle[]; lines: LineStyle[] } }
  | { t: 'line'; dx: number; dy: number }
  | { t: 'curve'; cdx: number; cdy: number; adx: number; ady: number };

/** SHAPE / SHAPEWITHSTYLE records. `styled` reads new style tables (DefineShape 2+); `version` reads them. */
export function readRecords(r: Reader, version: number, styled: boolean, maxRecords = 1_000_000): ShapeRecord[] {
  r.align();
  let fillBits = r.ub(4), lineBits = r.ub(4);
  const out: ShapeRecord[] = [];
  for (;;) {
    if (out.length > maxRecords) throw new SwfError(`shape has more than ${maxRecords} records`);
    if (!r.flag()) {
      const newStyles = r.flag(), hasLine = r.flag(), hasFill1 = r.flag(), hasFill0 = r.flag(), moveTo = r.flag();
      if (!newStyles && !hasLine && !hasFill1 && !hasFill0 && !moveTo) break;
      const rec: ShapeRecord & { t: 'style' } = { t: 'style' };
      if (moveTo) { const n = r.ub(5); rec.moveTo = [r.sb(n), r.sb(n)]; }
      if (hasFill0) rec.fill0 = r.ub(fillBits);
      if (hasFill1) rec.fill1 = r.ub(fillBits);
      if (hasLine) rec.line = r.ub(lineBits);
      if (newStyles && styled) {
        rec.styles = readStyles(r, version);
        r.align();
        fillBits = r.ub(4);
        lineBits = r.ub(4);
      }
      out.push(rec);
    } else if (r.flag()) {
      const n = r.ub(4) + 2;
      if (r.flag()) out.push({ t: 'line', dx: r.sb(n), dy: r.sb(n) });
      else if (r.flag()) out.push({ t: 'line', dx: 0, dy: r.sb(n) });
      else out.push({ t: 'line', dx: r.sb(n), dy: 0 });
    } else {
      const n = r.ub(4) + 2;
      out.push({ t: 'curve', cdx: r.sb(n), cdy: r.sb(n), adx: r.sb(n), ady: r.sb(n) });
    }
  }
  r.align();
  return out;
}

/** An edge in absolute twips. A straight edge has `c` undefined. `e` is the morph end edge as a curve; `eLine`: the
 *  end edge is straight. */
interface Edge { x0: number; y0: number; x1: number; y1: number; c?: [number, number]; e?: [number, number, number, number, number, number]; eLine?: boolean }

function reverse(e: Edge): Edge {
  return {
    x0: e.x1, y0: e.y1, x1: e.x0, y1: e.y0, c: e.c,
    e: e.e && [e.e[4], e.e[5], e.e[2], e.e[3], e.e[0], e.e[1]],
    ...(e.eLine ? { eLine: true } : {}),
  };
}

function emit(path: PathData, end: PathData | undefined, e: Edge, move: boolean) {
  if (move) {
    path.push(0, e.x0, e.y0);
    end?.push(0, e.e![0], e.e![1]);
  }
  if (end) {
    // start and end have the same commands: straight when both edges are straight (Flash Player then draws a
    // straight edge, which its edge builder never cuts in half), else a curve (a straight one through its middle)
    if (!e.c && e.eLine) {
      path.push(1, e.x1, e.y1);
      end.push(1, e.e![4], e.e![5]);
      return;
    }
    const c = e.c ?? [(e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2];
    path.push(2, c[0], c[1], e.x1, e.y1);
    end.push(2, e.e![2], e.e![3], e.e![4], e.e![5]);
  } else if (e.c) path.push(2, e.c[0], e.c[1], e.x1, e.y1);
  else path.push(1, e.x1, e.y1);
}

/** True when edge `e` of a morph shape does not start where edge `prev` ends in the end shape. The start shape
 *  joins them, the end shape does not: Flash Player draws each edge by itself, so the sub-path starts again there. */
function endGap(prev: Edge | undefined, e: Edge): boolean {
  return prev?.e !== undefined && e.e !== undefined && (prev.e[4] !== e.e[0] || prev.e[5] !== e.e[1]);
}

/** Joins the edges of one fill into contours: each contour follows edges end to start until it closes. */
function fillPath(edges: Edge[], morph: boolean): { path: PathData; end?: PathData } {
  const key = (x: number, y: number) => `${x},${y}`;
  const from = new Map<string, number[]>();
  edges.forEach((e, i) => {
    const k = key(e.x0, e.y0);
    const l = from.get(k);
    if (l) l.push(i); else from.set(k, [i]);
  });
  const used = new Uint8Array(edges.length);
  const path: PathData = [];
  const end: PathData | undefined = morph ? [] : undefined;
  for (let s = 0; s < edges.length; s++) {
    if (used[s]) continue;
    let i = s;
    const sx = edges[s]!.x0, sy = edges[s]!.y0;
    let prev: Edge | undefined;
    for (;;) {
      used[i] = 1;
      const e = edges[i]!;
      emit(path, end, e, !prev || endGap(prev, e));
      prev = e;
      if (e.x1 === sx && e.y1 === sy) break;
      const next = from.get(key(e.x1, e.y1))?.find((j) => !used[j]);
      if (next === undefined) break;
      i = next;
    }
  }
  return { path, end };
}

/** Keeps edges in order; a gap starts a new sub-path. */
function linePath(edges: Edge[], morph: boolean): { path: PathData; end?: PathData } {
  const path: PathData = [];
  const end: PathData | undefined = morph ? [] : undefined;
  let px = NaN, py = NaN, prev: Edge | undefined;
  for (const e of edges) {
    emit(path, end, e, e.x0 !== px || e.y0 !== py || endGap(prev, e));
    px = e.x1; py = e.y1; prev = e;
  }
  return { path, end };
}

interface Built { fills: FillStyle[]; lines: LineStyle[]; paths: (DrawPath & { end?: PathData })[] }

/**
 * Turns records into draw paths. Each style group (the styles up to a new-styles record) draws its fills in style order,
 * then its lines in style order. Style indexes in the paths are global indexes into the returned tables.
 * `endRecords` are the end records of a morph shape.
 */
function build(records: ShapeRecord[], fills0: FillStyle[], lines0: LineStyle[], endRecords?: ShapeRecord[]): Built {
  const morph = !!endRecords;
  const fills = [...fills0], lines = [...lines0];
  const out: Built['paths'] = [];
  let fillBase = 0, lineBase = 0;
  let groupFills = new Map<number, Edge[]>(), groupLines = new Map<number, Edge[]>();
  const flush = () => {
    for (const k of [...groupFills.keys()].sort((a, b) => a - b)) {
      const p = fillPath(groupFills.get(k)!, morph);
      if (p.path.length) out.push({ kind: 'fill', style: fillBase + k - 1, path: p.path, ...(p.end ? { end: p.end } : {}) });
    }
    for (const k of [...groupLines.keys()].sort((a, b) => a - b)) {
      const p = linePath(groupLines.get(k)!, morph);
      if (p.path.length) out.push({ kind: 'line', style: lineBase + k - 1, path: p.path, ...(p.end ? { end: p.end } : {}) });
    }
    groupFills = new Map();
    groupLines = new Map();
  };
  const add = (m: Map<number, Edge[]>, k: number, e: Edge) => {
    const l = m.get(k);
    if (l) l.push(e); else m.set(k, [e]);
  };
  let x = 0, y = 0, ex = 0, ey = 0;
  let fill0 = 0, fill1 = 0, line = 0;
  let ei = 0;
  /** The next end record that is an edge; a style record on the way moves the end pen. */
  const nextEnd = (): ShapeRecord => {
    for (;;) {
      const rec = endRecords![ei++];
      if (!rec) throw new SwfError('morph shape: end shape has fewer edges than the start shape');
      if (rec.t !== 'style') return rec;
      if (rec.moveTo) { ex = rec.moveTo[0]; ey = rec.moveTo[1]; }
    }
  };
  for (const rec of records) {
    if (rec.t === 'style') {
      if (rec.styles) {
        flush();
        fillBase = fills.length;
        lineBase = lines.length;
        fills.push(...rec.styles.fills);
        lines.push(...rec.styles.lines);
        fill0 = fill1 = line = 0;
      }
      if (rec.fill0 !== undefined) fill0 = rec.fill0;
      if (rec.fill1 !== undefined) fill1 = rec.fill1;
      if (rec.line !== undefined) line = rec.line;
      if (rec.moveTo) {
        x = rec.moveTo[0]; y = rec.moveTo[1];
        if (morph) {
          // the end shape has its own move record for each start move
          const m = endRecords![ei];
          if (m?.t === 'style') { ei++; if (m.moveTo) { ex = m.moveTo[0]; ey = m.moveTo[1]; } }
        }
      }
      continue;
    }
    const e: Edge = { x0: x, y0: y, x1: 0, y1: 0 };
    if (rec.t === 'line') { e.x1 = x + rec.dx; e.y1 = y + rec.dy; }
    else { e.c = [x + rec.cdx, y + rec.cdy]; e.x1 = e.c[0] + rec.adx; e.y1 = e.c[1] + rec.ady; }
    x = e.x1; y = e.y1;
    if (morph) {
      const r2 = nextEnd();
      const sx = ex, sy = ey;
      if (r2.t === 'line') { ex += r2.dx; ey += r2.dy; e.e = [sx, sy, (sx + ex) / 2, (sy + ey) / 2, ex, ey]; e.eLine = true; }
      else if (r2.t === 'curve') { const cx = ex + r2.cdx, cy = ey + r2.cdy; ex = cx + r2.adx; ey = cy + r2.ady; e.e = [sx, sy, cx, cy, ex, ey]; }
    }
    if (fill1) add(groupFills, fill1, e);
    if (fill0) add(groupFills, fill0, reverse(e));
    if (line) add(groupLines, line, e);
  }
  flush();
  return { fills, lines, paths: out };
}

/** A font glyph (SHAPE without style tables): one closed fill path. Either side of an edge may hold the glyph fill. */
export function readShapeGlyph(r: Reader): PathData {
  const records = readRecords(r, 1, false);
  const solid: FillStyle = { type: 'solid', color: [0, 0, 0, 255] };
  return build(records, [solid], []).paths.find((p) => p.kind === 'fill')?.path ?? [];
}

/** DefineShape, DefineShape2, DefineShape3 or DefineShape4 (`version` 1-4). */
export function readShape(body: Uint8Array, version: number): Shape {
  const r = new Reader(body);
  const id = r.u16();
  const bounds = r.rect();
  if (version === 4) { r.rect(); r.u8(); }
  const styles = readStyles(r, version);
  const records = readRecords(r, version, version >= 2);
  const b = build(records, styles.fills, styles.lines);
  return { kind: 'shape', id, bounds, fills: b.fills, lines: b.lines, paths: b.paths };
}

/** DefineMorphShape (`version` 1) or DefineMorphShape2 (`version` 2). */
export function readMorph(body: Uint8Array, version: number): MorphShape {
  const r = new Reader(body);
  const id = r.u16();
  const startBounds = r.rect();
  const endBounds = r.rect();
  if (version === 2) { r.rect(); r.rect(); r.u8(); }
  const endOffset = r.u32();
  const endAt = r.pos + endOffset;
  const fills: MorphShape['fills'] = [];
  const nf = styleCount(r, true);
  for (let i = 0; i < nf; i++) fills.push(readMorphFill(r));
  const lines: MorphShape['lines'] = [];
  const nl = styleCount(r, true);
  for (let i = 0; i < nl; i++) lines.push(readMorphLine(r, version));
  const startRecords = readRecords(r, 3, false);
  // offset 0: the end shape is left out (Flash writes it for a morph that does not change): the start is the end
  let endRecords = startRecords;
  if (endOffset !== 0) {
    if (endAt > body.length || endAt < r.pos - 1) throw new SwfError(`morph shape ${id}: bad end-edges offset`);
    const er = new Reader(body, Math.min(endAt, body.length));
    endRecords = er.left ? readRecords(er, 3, false) : [];
  }
  // build with the start fills and lines; the style tables do not change inside a morph shape
  const b = build(startRecords, fills.map((f) => f.start), lines.map((l) => l.start), endRecords);
  return { kind: 'morph', id, startBounds, endBounds, fills, lines, paths: b.paths.map((p) => ({ ...p, end: p.end ?? [] })) };
}

function readMorphFill(r: Reader): { start: FillStyle; end: FillStyle } {
  const type = r.u8();
  if (type === 0x00) return { start: { type: 'solid', color: r.rgba() }, end: { type: 'solid', color: r.rgba() } };
  if (type === 0x10 || type === 0x12 || type === 0x13) {
    const m0 = r.matrix(), m1 = r.matrix();
    r.align();
    const spread = SPREADS[r.ub(2)] ?? 'pad';
    const linearRgb = r.ub(2) === 1;
    const n = r.ub(4);
    const s0: GradientStop[] = [], s1: GradientStop[] = [];
    for (let i = 0; i < n; i++) { s0.push({ ratio: r.u8(), color: r.rgba() }); s1.push({ ratio: r.u8(), color: r.rgba() }); }
    if (type === 0x13) {
      const f0 = r.fixed8(), f1 = r.fixed8();
      return { start: { type: 'focal', matrix: m0, stops: s0, spread, linearRgb, focal: f0 }, end: { type: 'focal', matrix: m1, stops: s1, spread, linearRgb, focal: f1 } };
    }
    const t = type === 0x10 ? 'linear' : 'radial';
    return { start: { type: t, matrix: m0, stops: s0, spread, linearRgb }, end: { type: t, matrix: m1, stops: s1, spread, linearRgb } };
  }
  if (type >= 0x40 && type <= 0x43) {
    const bitmap = r.u16();
    const m0 = r.matrix(), m1 = r.matrix();
    const repeat = type === 0x40 || type === 0x42, smooth = type < 0x42;
    return { start: { type: 'bitmap', bitmap, matrix: m0, repeat, smooth }, end: { type: 'bitmap', bitmap, matrix: m1, repeat, smooth } };
  }
  throw new SwfError(`unknown morph fill style type 0x${type.toString(16)}`);
}

function readMorphLine(r: Reader, version: number): { start: LineStyle; end: LineStyle } {
  const w0 = r.u16(), w1 = r.u16();
  if (version === 1) return { start: plainLine(w0, r.rgba()), end: plainLine(w1, r.rgba()) };
  const { hasFill, style: base } = lineFlags(r);
  if (hasFill) {
    const f = readMorphFill(r);
    const c0: Rgba = f.start.type === 'solid' ? f.start.color : [0, 0, 0, 255];
    const c1: Rgba = f.end.type === 'solid' ? f.end.color : [0, 0, 0, 255];
    return {
      start: { ...base, width: w0, color: c0, ...(f.start.type === 'solid' ? {} : { fill: f.start }) },
      end: { ...base, width: w1, color: c1, ...(f.end.type === 'solid' ? {} : { fill: f.end }) },
    };
  }
  return { start: { ...base, width: w0, color: r.rgba() }, end: { ...base, width: w1, color: r.rgba() } };
}
