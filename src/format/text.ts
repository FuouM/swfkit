// Fonts with glyph outlines (DefineFont2/3), static text (DefineText 1/2) and edit text (DefineEditText).
import { Reader, SwfError, type Matrix, type Rect, type Rgba } from './reader.ts';
import { readShapeGlyph, type PathData } from './shape.ts';

export interface Font {
  kind: 'font';
  id: number;
  name: string;
  /** Glyph units per em: 1024 (DefineFont2) or 20480 (DefineFont3). */
  em: number;
  bold: boolean;
  italic: boolean;
  /** One closed fill path per glyph, in glyph units. */
  glyphs: PathData[];
  /** The code point of each glyph. */
  codes: number[];
  /** Advance of each glyph in glyph units, when the font has a layout. */
  advances?: number[];
  ascent?: number;
  descent?: number;
  leading?: number;
  /** The CSM table hint of DefineFontAlignZones for advanced anti-aliasing: 0 thin (also without the tag), 1 medium,
   *  2 thick. */
  csmHint?: number;
  /** The alignment zone of each glyph (DefineFontAlignZones), 5 numbers a glyph: x, y, width, height in em (y up
   *  from the baseline), mask (1: the x zone is set, 2: the y zone). Flash Player's grid fit of advanced
   *  anti-aliasing puts the zone on the px grid. */
  zones?: number[];
}

export interface TextRun {
  font: number;
  color: Rgba;
  /** Twips. */
  height: number;
  x: number;
  y: number;
  /** [glyph index, advance in twips]. */
  glyphs: [number, number][];
}

/** CSMTextSettings with advanced anti-aliasing on: Flash Player draws the text with Saffron (pixel coverage from the
 *  distance to the glyph outline) instead of as filled shapes. */
export interface Csm {
  grid: 'none' | 'pixel' | 'subpixel';
  /** -200..200: moves both cutoffs of the coverage ramp outward. */
  thickness: number;
  /** -400..400: moves the cutoffs toward each other. */
  sharpness: number;
}

export interface StaticText {
  kind: 'text';
  id: number;
  bounds: Rect;
  matrix: Matrix;
  runs: TextRun[];
  csm?: Csm;
}

export interface EditText {
  kind: 'edittext';
  id: number;
  bounds: Rect;
  text: string;
  html: boolean;
  font?: number;
  fontClass?: string;
  /** Twips. */
  height?: number;
  color?: Rgba;
  align?: 'left' | 'right' | 'center' | 'justify';
  leftMargin?: number;
  rightMargin?: number;
  indent?: number;
  leading?: number;
  variable: string;
  wordWrap: boolean;
  multiline: boolean;
  useOutlines: boolean;
  border: boolean;
  autoSize: boolean;
}

/** The glyph outlines of a font: glyph i spans `tableAt + offsets[i]` up to the next offset, the last up to `end`. */
function readGlyphs(body: Uint8Array, id: number, tableAt: number, offsets: number[], end: number): PathData[] {
  const n = offsets.length;
  const glyphs: PathData[] = [];
  for (let i = 0; i < n; i++) {
    const at = tableAt + offsets[i]!;
    const to = i + 1 < n ? tableAt + offsets[i + 1]! : end;
    if (at > body.length || to > body.length || to < at) throw new SwfError(`font ${id}: glyph ${i} offset out of range`);
    glyphs.push(at === to ? [] : readShapeGlyph(new Reader(body, at, to)));
  }
  return glyphs;
}

/** DefineFont2 (`version` 2) or DefineFont3 (`version` 3). */
export function readFont(body: Uint8Array, version: number): Font {
  const r = new Reader(body);
  const id = r.u16();
  const flags = r.u8();
  const hasLayout = !!(flags & 0x80), wideOffsets = !!(flags & 0x08), wideCodes = !!(flags & 0x04);
  const italic = !!(flags & 0x02), bold = !!(flags & 0x01);
  r.u8(); // language
  const nameLen = r.u8();
  const name = new TextDecoder('utf-8').decode(r.bytesN(nameLen)).replace(/\0+$/, '');
  const n = r.u16();
  const tableAt = r.pos;
  const offsets: number[] = [];
  for (let i = 0; i < n; i++) offsets.push(wideOffsets ? r.u32() : r.u16());
  const codeTableOffset = n > 0 || r.left >= (wideOffsets ? 4 : 2) ? (wideOffsets ? r.u32() : r.u16()) : 0;
  const glyphs = readGlyphs(body, id, tableAt, offsets, tableAt + codeTableOffset);
  r.pos = tableAt + codeTableOffset;
  const codes: number[] = [];
  for (let i = 0; i < n; i++) codes.push(wideCodes ? r.u16() : r.u8());
  const font: Font = { kind: 'font', id, name, em: version === 3 ? 20480 : 1024, bold, italic, glyphs, codes };
  if (hasLayout && r.left >= 6) {
    font.ascent = r.u16();
    font.descent = r.u16();
    font.leading = r.s16();
    font.advances = [];
    for (let i = 0; i < n; i++) font.advances.push(r.s16());
  }
  return font;
}

/** DefineFont (version 1): glyph outlines only. The name and the code table come in DefineFontInfo (`readFontInfo`). */
export function readFont1(body: Uint8Array): Font {
  const r = new Reader(body);
  const id = r.u16();
  const tableAt = r.pos;
  const first = r.left >= 2 ? r.u16() : 0;
  const n = first >> 1;
  const offsets = n ? [first] : [];
  for (let i = 1; i < n; i++) offsets.push(r.u16());
  const glyphs = readGlyphs(body, id, tableAt, offsets, body.length);
  return { kind: 'font', id, name: '', em: 1024, bold: false, italic: false, glyphs, codes: [] };
}

/** DefineFontInfo (`version` 1) or DefineFontInfo2 (`version` 2): the name, style and code table of a DefineFont. */
export function readFontInfo(body: Uint8Array, version: number, glyphCount: number): { id: number; name: string; bold: boolean; italic: boolean; codes: number[] } {
  const r = new Reader(body);
  const id = r.u16();
  const name = new TextDecoder('utf-8').decode(r.bytesN(r.u8())).replace(/\0+$/, '');
  const flags = r.u8();
  const wide = version === 2 || !!(flags & 0x01);
  if (version === 2) r.u8(); // language
  const codes: number[] = [];
  for (let i = 0; i < glyphCount && r.left >= (wide ? 2 : 1); i++) codes.push(wide ? r.u16() : r.u8());
  return { id, name, bold: !!(flags & 0x02), italic: !!(flags & 0x04), codes };
}

/** DefineText (`version` 1, RGB) or DefineText2 (`version` 2, RGBA). */
export function readText(body: Uint8Array, version: number): StaticText {
  const r = new Reader(body);
  const id = r.u16();
  const bounds = r.rect();
  const matrix = r.matrix();
  const glyphBits = r.u8(), advanceBits = r.u8();
  const runs: TextRun[] = [];
  let font = 0, color: Rgba = [0, 0, 0, 255], height = 0, x = 0, y = 0;
  for (;;) {
    const f = r.u8();
    if (f === 0) break;
    if (f & 0x08) font = r.u16();
    if (f & 0x04) color = version === 2 ? r.rgba() : r.rgb();
    if (f & 0x01) x = r.s16();
    if (f & 0x02) y = r.s16();
    if (f & 0x08) height = r.u16();
    const count = r.u8();
    const glyphs: [number, number][] = [];
    for (let i = 0; i < count; i++) glyphs.push([r.ub(glyphBits), r.sb(advanceBits)]);
    r.align();
    runs.push({ font, color, height, x, y, glyphs });
    for (const g of glyphs) x += g[1];
  }
  return { kind: 'text', id, bounds, matrix, runs };
}

const GRIDS = ['none', 'pixel', 'subpixel'] as const;

/** CSMTextSettings: the text id and its settings, or null when the text keeps normal anti-aliasing. */
export function readCsmTextSettings(body: Uint8Array): { id: number; csm: Csm | null } {
  const r = new Reader(body);
  const id = r.u16();
  const flashType = r.ub(2) === 1;
  const grid = GRIDS[r.ub(3)] ?? 'none';
  r.ub(3);
  const thickness = r.f32(), sharpness = r.f32();
  return { id, csm: flashType ? { grid, thickness, sharpness } : null };
}

/** A zone number of DefineFontAlignZones as Flash Player reads it: sign, 5 bits exponent (less 16), 10 bits mantissa
 *  over 1024, without the implied 1 of a half float. */
function zoneNumber(v: number): number {
  return (v & 0x8000 ? -1 : 1) * ((v & 0x3ff) / 1024) * 2 ** (((v >> 10) & 31) - 16);
}

/** DefineFontAlignZones: the font id, its CSM table hint and the zone of each glyph (`Font.zones`). A zone record
 *  holds two pairs of numbers: Flash Player reads the first pair as x and y, the second as width and height. */
export function readFontAlignZones(body: Uint8Array): { id: number; hint: number; zones: number[] } {
  const r = new Reader(body);
  const id = r.u16(), hint = r.ub(2);
  r.ub(6);
  const zones: number[] = [];
  while (r.left >= 10) {
    const n = r.u8();
    const v = [0, 0, 0, 0];
    for (let i = 0; i < n * 2; i++) { const x = r.u16(); if (i < 4) v[i] = zoneNumber(x); }
    zones.push(...v, r.u8() & 3);
  }
  return { id, hint, zones };
}

const ALIGNS = ['left', 'right', 'center', 'justify'] as const;

export function readEditText(body: Uint8Array): EditText {
  const r = new Reader(body);
  const id = r.u16();
  const bounds = r.rect();
  const f1 = r.u8(), f2 = r.u8();
  const hasText = !!(f1 & 0x80), wordWrap = !!(f1 & 0x40), multiline = !!(f1 & 0x20);
  const hasColor = !!(f1 & 0x04), hasMaxLength = !!(f1 & 0x02), hasFont = !!(f1 & 0x01);
  const hasFontClass = !!(f2 & 0x80), autoSize = !!(f2 & 0x40), hasLayout = !!(f2 & 0x20);
  const border = !!(f2 & 0x08), html = !!(f2 & 0x02), useOutlines = !!(f2 & 0x01);
  const t: EditText = { kind: 'edittext', id, bounds, text: '', html, variable: '', wordWrap, multiline, useOutlines, border, autoSize };
  if (hasFont) t.font = r.u16();
  if (hasFontClass) t.fontClass = r.string();
  if (hasFont || hasFontClass) t.height = r.u16();
  if (hasColor) t.color = r.rgba();
  if (hasMaxLength) r.u16();
  if (hasLayout) {
    t.align = ALIGNS[r.u8()] ?? 'left';
    t.leftMargin = r.u16();
    t.rightMargin = r.u16();
    t.indent = r.u16();
    t.leading = r.s16();
  }
  t.variable = r.string();
  if (hasText) t.text = r.string();
  return t;
}
