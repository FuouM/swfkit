// Static text with advanced anti-aliasing (CSMTextSettings), as Flash Player draws it with Saffron. The rules of this
// module are those of Flash Player (NPSWF64 32.0.0.371), not fitted values:
// - The density of a sample is a ramp over its signed distance to the glyph outline (device px, inside positive),
//   from 0 at the outside cutoff to 255 at the inside cutoff.
// - The cutoffs come from a table by the size on the screen. Flash Player has a table for each of 49 font names. A
//   font with another name takes the table of its CSM hint. Thickness and sharpness move the cutoffs.
// - The size of the glyphs is a whole number of quarter px.
// - Text that is not turned: the pen of each glyph rounds to a grid and moves half a px right. The grid fit then puts
//   the alignment zone of the glyph (DefineFontAlignZones) on the px grid: the glyph gets a scale that makes the
//   zone a whole number of px wide and high, and moves so the zone starts in the middle of a px.
// - A px takes its sample at its bottom left corner, not at its centre.
// - A text px blends over the px below in bytes, by the density of each channel (`textByte`).
// LCD (`lcd`): Flash Player on a screen with ClearType gives each colour channel its own sample, a third of a px apart,
// and limits the colour of a px (LCD_LIMIT). A text then has colour fringes. That is the picture of one kind of
// screen: use it to compare with Flash Player frames, not for a video. Flash Player sets the LCD mode to 0 for a text
// whose rotation is not 0.
// Only a text under a scale and a rotation draws with Saffron (`saffronDraws`). A skewed or mirrored text draws its
// glyph outlines as a text without advanced anti-aliasing does.
// Both renderers draw the bitmaps that this module makes (CPU work, cached per text, scale and colour).
import type { ColorTransform, Csm, Font, Matrix, Rgba, StaticText } from './format/doc';
import { rint } from './fixed';
import { cxColor, FLASH_GRID, gridMatrix, mul } from './geom';
import { solidColor } from './gradient';

/** Sizes in pt (4/3 px), each with its inside and outside cutoff in px: size, in, out, size, in, out... */
type Table = readonly number[];
/** The table of dark text, then of light text. */
type Tables = readonly [Table, Table];
const table = (...entries: [number, number, number][]): Table => entries.flat();

const ARIAL: Tables = [
  table([6, 0.436, -0.44], [8, 0.494, -0.43], [9, 0.56, -0.42], [13, 0.56, -0.42], [20, 0.61, -0.47]),
  table([6, 0.075, -0.675], [9, 0.305, -0.545], [12, 0.44, -0.5], [20, 0.65, -0.55]),
];
const ARIAL_BLACK: Tables = [
  table([6, 0.56, -0.42], [12, 0.56, -0.42], [20, 0.61, -0.47]),
  table([6, 0.175, -0.575], [9, 0.455, -0.395], [12, 0.52, -0.42], [20, 0.65, -0.55]),
];
const COURIER: Tables = [
  table([6, 0.25, -0.53], [9, 0.2, -0.44], [10, 0.238, -0.438], [20, 0.4, -0.6]),
  table([6, 0.075, -0.825], [9, 0.025, -0.825], [12, 0.12, -0.82], [20, 0.34, -0.86]),
];
const TIMES: Tables = [
  table([6, 0.336, -0.485], [12, 0.54, -0.44], [20, 0.65, -0.55]),
  table([6, 0.105, -0.765], [9, 0.195, -0.835], [12, 0.32, -0.76], [20, 0.4, -0.8]),
];
const VERDANA: Tables = [
  table([6, 0.304, -0.405], [8, 0.373, -0.407], [9, 0.56, -0.42], [13, 0.56, -0.42], [20, 0.61, -0.47]),
  table([6, 0.075, -0.675], [9, 0.255, -0.595], [12, 0.4, -0.54], [20, 0.65, -0.55]),
];

/** The tables of the plugin by font name (its table at 0x31747740). */
const BY_NAME: Record<string, Tables> = {
  Arial: ARIAL, 'Arial Italic': ARIAL, 'Bookman OS': ARIAL, 'Century Schoolbook': ARIAL, 'Gill Sans MT': ARIAL, 'Lucida Console': ARIAL,
  'Lucida Sans Regular': ARIAL, 'OCR A Extended': ARIAL, 'Old English Text MT': ARIAL, Onyx: ARIAL, Rockwell: ARIAL, Tahoma: ARIAL, 'Tw Cen MT': ARIAL,
  'Arial Black': ARIAL_BLACK, Forte: ARIAL_BLACK, 'Matura MT Script Capitals': ARIAL_BLACK, 'Script MT Bold': ARIAL_BLACK, Webdings: ARIAL_BLACK,
  Windgdings: ARIAL_BLACK,
  Castellar: COURIER, 'Courier New': COURIER, 'Perpetua Titling MT Light': COURIER,
  'Bodoni MT': TIMES, Centaur: TIMES, 'Engravers MT': TIMES, 'Felix Titling': TIMES, 'Footlight MT Light': TIMES, Garamond: TIMES,
  'Imprint MT Shadow': TIMES, 'Palace Script MT': TIMES, Perpetua: TIMES, 'Times New Roman': TIMES,
  'Andale Mono IPA': VERDANA, 'Bell MT': VERDANA, 'Calisto MT': VERDANA, 'Colona MT': VERDANA, Verdana: VERDANA,
  'Bernard MT Condensed': [
    table([6, 0.77, -0.29], [12, 0.54, -0.44], [20, 0.65, -0.55]),
    table([6, 0.393, -0.473], [12, 0.498, -0.443], [20, 0.695, -0.637]),
  ],
  'Century Gothic': [
    table([6, 0.33, -0.45], [12, 0.53, -0.43], [20, 0.65, -0.55]),
    table([6, 0.035, -0.715], [9, 0.115, -0.735], [12, 0.29, -0.65], [20, 0.54, -0.66]),
  ],
  'Comic Sans MS': [
    table([6, 0.365, -0.415], [12, 0.53, -0.43], [20, 0.65, -0.55]),
    table([6, 0.075, -0.675], [9, 0.305, -0.545], [12, 0.44, -0.5], [20, 0.65, -0.55]),
  ],
  'Curlz MT': [
    table([6, 0.336, -0.485], [10, 0.238, -0.438], [20, 0.4, -0.6]),
    table([6, 0.01, -0.781], [10, 0.059, -0.824], [20, 0.34, -0.86]),
  ],
  Georgia: [
    table([6, 0.56, -0.5], [8, 0.56, -0.5], [9, 0.55, -0.48], [10, 0.575, -0.475], [20, 0.65, -0.55]),
    table([6, 0.025, -0.725], [9, 0.155, -0.895], [12, 0.235, -0.815], [20, 0.41, -0.79]),
  ],
  Helvetica: [
    table([6, 0.373, -0.407], [8, 0.49, -0.39], [9, 0.56, -0.42], [13, 0.56, -0.42], [20, 0.61, -0.47]),
    table([6, 0.075, -0.675], [9, 0.255, -0.595], [12, 0.39, -0.55], [20, 0.65, -0.55]),
  ],
  Impact: [
    table([6, 0.77, -0.29], [20, 0.77, -0.29]),
    table([6, 0.075, -0.675], [9, 0.45, -0.405], [12, 0.57, -0.37], [20, 0.7, -0.5]),
  ],
  'Trebuchet MS': [
    table([6, 0.42, -0.36], [8, 0.49, -0.39], [9, 0.56, -0.42], [13, 0.56, -0.42], [20, 0.61, -0.47]),
    table([6, 0.075, -0.675], [9, 0.255, -0.595], [12, 0.44, -0.5], [20, 0.65, -0.55]),
  ],
};

/** Italic fonts with their own table in the plugin. */
const BY_NAME_ITALIC: Record<string, Tables> = {
  Arial: [
    table([6, 0.316, -0.416], [12, 0.516, -0.416], [20, 0.65, -0.55]),
    table([6, 0.065, -0.685], [9, 0.155, -0.695], [12, 0.32, -0.62], [20, 0.55, -0.65]),
  ],
  Georgia: [
    table([6, 0.315, -0.465], [12, 0.53, -0.43], [20, 0.65, -0.55]),
    table([6, 0.025, -0.725], [6, 0.105, -0.745], [12, 0.18, -0.76], [20, 0.41, -0.79]),
  ],
  'Times New Roman': [
    table([6, 0.337, -0.437], [12, 0.53, -0.43], [20, 0.65, -0.55]),
    table([6, 0.015, -0.735], [9, 0.065, -0.785], [12, 0.21, -0.73], [20, 0.32, -0.88]),
  ],
};

/** A font with a name that the plugin does not know: the table of its CSM hint (thin, medium, thick). */
const BY_HINT: readonly Tables[] = [COURIER, ARIAL, ARIAL_BLACK];

function tablesOf(font: Font): Tables {
  const italic = font.italic && !font.bold ? BY_NAME_ITALIC[font.name] : undefined;
  return italic ?? BY_NAME[font.name] ?? BY_HINT[Math.min(2, font.csmHint ?? 0)]!;
}

/** Px in a pt, as the plugin has it (a 32-bit float). */
const PT = Math.fround(4 / 3);

/**
 * The inside and outside cutoffs (px) at `ppem` px per em. Between the nearest size below (or equal) and the nearest
 * size above: linear. Past an end of the table: the cutoffs of that end. Then thickness (-200..200) moves both by
 * -thickness * ppem / 10000, and sharpness (-400..400) moves them toward each other by sharpness * ppem / 20000.
 */
function cutoffs(t: Table, ppem: number, thickness: number, sharpness: number): [number, number] {
  let lo = -1, hi = -1;
  for (let i = 0; i < t.length; i += 3) {
    const size = t[i]! * PT;
    if (ppem < size) { if (hi < 0 || size < t[hi]! * PT) hi = i; }
    else if (lo < 0 || t[lo]! * PT <= size) lo = i;
  }
  let inside: number, outside: number;
  if (lo >= 0 && hi >= 0) {
    const f = (ppem - t[lo]! * PT) / (t[hi]! * PT - t[lo]! * PT);
    inside = t[lo + 1]! + (t[hi + 1]! - t[lo + 1]!) * f;
    outside = t[lo + 2]! + (t[hi + 2]! - t[lo + 2]!) * f;
  } else {
    const e = lo >= 0 ? lo : hi;
    inside = t[e + 1]!;
    outside = t[e + 2]!;
  }
  const th = Math.max(-0.02, Math.min(0.02, thickness / 10000)), sh = Math.max(-0.04, Math.min(0.04, sharpness / 10000));
  return [inside - (sh * 0.5 + th) * ppem, outside + (sh * 0.5 - th) * ppem];
}

/** Flash's light text: luma 30:59:11 of the colour as drawn above 200 of 255. */
function isLight(r: number, g: number, b: number): boolean {
  return 30 * r + 59 * g + 11 * b > 20000;
}

/** A text bitmap in device px, rows top down, at (x, y). `data`: the colour of the text at each px, premultiplied
 *  bytes as Flash Player holds a solid colour (`solidColor`). `density`: the density (0..255) of each colour channel
 *  (the same in r, g and b without LCD), and of green in a. `textByte` blends a px over a px below. */
export interface SaffronBitmap { x: number; y: number; w: number; h: number; data: Uint8ClampedArray; density: Uint8ClampedArray }

/**
 * A byte of the px below a text px after the text, as the span code of Flash Player blends
 * a text: below + ((colour - (below * alpha >> 8)) * density >> 8), with an arithmetic shift (rounds down, also when
 * the text is darker than the px below). `colour`: the premultiplied byte of the text colour; `alpha`: its alpha.
 * Full density over a px of 0 thus gives colour * 255 >> 8: white text on black is 254.
 */
export function textByte(below: number, colour: number, alpha: number, density: number): number {
  return below + (((colour - ((below * alpha) >> 8)) * density) >> 8);
}

/** `lcd`: colour fringes as on a screen with ClearType. `version`: the SWF version of the movie. */
export interface SaffronOptions { lcd: boolean; version: number }

interface Glyph {
  /** The outline as line segments x0 y0 x1 y1 in sample space: px (c, r) takes its sample at (c, r + 1). */
  segs: Float64Array;
  cin: number;
  cout: number;
  /** The colour as `solidColor` has it: premultiplied bytes. */
  color: Rgba;
  /** Px that can have coverage: x0, y0, x1, y1. */
  box: [number, number, number, number];
}

/** The grid fit puts the start of a zone at this part of a px: up to SWF 8 at 0.495 (measured), from SWF 9 on in the
 *  middle between two samples. */
const ZONE_AT = 0.495, ZONE_AT_9 = 0.5;

/** The move that puts `p` at `at` past a whole number, in (-0.5, 0.5]. */
function snap(p: number, at: number): number {
  const d = at - (p - Math.floor(p));
  return d <= -0.5 ? d + 1 : d > 0.5 ? d - 1 : d;
}

/**
 * The bitmap of static text `t` with advanced anti-aliasing under `m` (twips to device px) and colour transform `cx`.
 * `x` and `y` of the result are relative to `origin(t, m, [0, 0], o.version)` (any whole-px base gives the same bitmap: the
 * pens count from the origin).
 */
export function saffronText(t: StaticText, csm: Csm, m: Matrix, cx: ColorTransform | undefined, fontOf: (id: number) => Font | undefined, o: SaffronOptions): SaffronBitmap | null {
  // the translation of the text in whole samples (a quarter px), as of every object
  const tm = gridMatrix(mul(m, t.matrix), FLASH_GRID);
  const straight = isStraight(tm);
  const [ox, oy] = origin(t, m, [0, 0], o.version);
  // turned text keeps the part of a px of its origin
  const fx = straight ? 0 : tm.tx - ox, fy = straight ? 0 : tm.ty - oy;
  // a movie from SWF 9 on: the glyphs lie half a px left and up
  const late = o.version > 8 ? 0.5 : 0;
  const glyphs: Glyph[] = [];
  for (const run of t.runs) {
    const font = fontOf(run.font);
    if (!font) continue;
    const c = cxColor(run.color, cx);
    if (c[3] === 0 || tm.a * tm.d - tm.b * tm.c === 0) continue;
    const yScale = Math.hypot(tm.c, tm.d) * 20;
    const [cin, cout] = cutoffs(tablesOf(font)[isLight(c[0], c[1], c[2]) ? 1 : 0], (run.height / 20) * yScale, csm.thickness, csm.sharpness);
    // glyph units to twips, at the size that Flash draws: a whole number of quarter px
    const s = (rint(run.height / 5) / 4) * 20 / font.em;
    const margin = Math.max(-cout, 0) + 1;
    let x = run.x;
    for (const [g, adv] of run.glyphs) {
      // from the text origin as `origin` has it (a whole px when the text is not turned)
      let px = tm.a * x + tm.c * run.y + ox + fx, py = tm.b * x + tm.d * run.y + oy + fy;
      x += adv;
      const path = font.glyphs[g];
      if (!path?.length) continue;
      let a = tm.a * s, d = tm.d * s;
      if (straight) [px, py, a, d] = gridFit(px, py, a, d, font, g, csm, late);
      else {
        px -= late;
        py += late;
      }
      const segs = segments(path, a, straight ? 0 : tm.b * s, straight ? 0 : tm.c * s, d, px, py);
      glyphs.push({ segs, cin, cout, color: solidColor(run.color, cx), box: glyphBox(segs, margin) });
    }
  }
  return glyphs.length ? paint(glyphs, ox, oy, o.lcd && straight) : null;
}

/** The pen (`px`, `py`) and the scale (`a`, `d`) of glyph `g` of a text that is not turned, after the grid fit: the
 *  pen on its grid, half a px right, then the alignment zone of the glyph on the px grid. `late`: the half px shift of
 *  a movie from SWF 9 on. */
function gridFit(px: number, py: number, a: number, d: number, font: Font, g: number, csm: Csm, late: number): [number, number, number, number] {
  px = csm.grid === 'pixel' ? rint(px * 8 + 4) / 8 : rint(px * 4 + 2) / 4;
  py = csm.grid === 'none' ? rint(py * 4) / 4 : rint(py);
  px -= late;
  py += late;
  const z = font.zones, k = g * 5, mask = csm.grid === 'none' || !z ? 0 : z[k + 4] ?? 0;
  if (z && mask & 1) {
    const zx = z[k]! * font.em, zw = z[k + 2]! * font.em;
    if (zw !== 0) {
      // the zone a whole number of px wide (of thirds of a px under the subpixel grid fit)
      const n = csm.grid === 'subpixel' ? Math.trunc(a * zw * 3 + 0.5) / 3 : Math.trunc(a * zw + 0.5);
      if (n !== 0) a = n / zw;
    }
    let dx = snap(px + a * zx, late ? ZONE_AT_9 : ZONE_AT);
    if (csm.grid === 'subpixel') dx += dx < -1 / 6 ? 1 / 3 : dx >= 1 / 6 ? -1 / 3 : 0;
    px += dx;
  }
  if (z && mask & 2) {
    // y up, as Flash has it
    const zy = z[k + 1]! * font.em, zh = z[k + 3]! * font.em;
    let up = -py;
    if (zh !== 0) {
      const n = Math.trunc(d * zh + 0.8);
      if (n !== 0) { up += zy * (d - n / zh); d = n / zh; }
    }
    up += snap(up + d * zy, late ? ZONE_AT_9 : ZONE_AT);
    py = -up;
  }
  return [px, py, a, d];
}

/** The px that a glyph with outline `segs` can cover: x0, y0, x1, y1, `margin` px out from its outline. */
function glyphBox(segs: Float64Array, margin: number): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < segs.length; i += 2) {
    const u = segs[i]!, v = segs[i + 1]!;
    if (u < x0) x0 = u; if (u > x1) x1 = u;
    if (v < y0) y0 = v; if (v > y1) y1 = v;
  }
  return [Math.floor(x0 - margin), Math.floor(y0 - margin) - 1, Math.ceil(x1 + margin) + 1, Math.ceil(y1 + margin)];
}

/** The bitmap of the glyphs (at least one), relative to the device px (`ox`, `oy`). Null when it is empty or too
 *  large. */
function paint(glyphs: Glyph[], ox: number, oy: number, lcd: boolean): SaffronBitmap | null {
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  for (const g of glyphs) {
    X0 = Math.min(X0, g.box[0]); Y0 = Math.min(Y0, g.box[1]); X1 = Math.max(X1, g.box[2]); Y1 = Math.max(Y1, g.box[3]);
  }
  const w = X1 - X0, h = Y1 - Y0;
  if (w <= 0 || h <= 0 || w * h > 4096 * 4096) return null;
  const data = new Uint8ClampedArray(w * h * 4), density = new Uint8ClampedArray(w * h * 4);
  for (const g of glyphs) cover(g, data, density, X0, Y0, w, lcd);
  return { x: X0 - ox, y: Y0 - oy, w, h, data, density };
}

/**
 * The outline of a glyph as line segments in sample space, through the matrix a, b, c, d and the pen. Flash cuts a
 * curve into floor(sqrt(5 * e)) + 1 lines of equal parameter steps, with e the distance in px from the control point
 * to the middle of the chord.
 */
function segments(p: readonly number[], a: number, b: number, c: number, d: number, tx: number, ty: number): Float64Array {
  const out: number[] = [];
  let x = 0, y = 0;
  const X = (u: number, v: number) => a * u + c * v + tx, Y = (u: number, v: number) => b * u + d * v + ty;
  for (let i = 0; i < p.length;) {
    const op = p[i]!;
    if (op === 0) { x = X(p[i + 1]!, p[i + 2]!); y = Y(p[i + 1]!, p[i + 2]!); i += 3; continue; }
    if (op === 1) {
      const nx = X(p[i + 1]!, p[i + 2]!), ny = Y(p[i + 1]!, p[i + 2]!);
      out.push(x, y, nx, ny);
      x = nx; y = ny; i += 3;
      continue;
    }
    const qx = X(p[i + 1]!, p[i + 2]!), qy = Y(p[i + 1]!, p[i + 2]!), ex = X(p[i + 3]!, p[i + 4]!), ey = Y(p[i + 3]!, p[i + 4]!);
    const n = Math.floor(Math.sqrt(5 * Math.hypot(qx - (x + ex) / 2, qy - (y + ey) / 2))) + 1;
    let lx = x, ly = y;
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      const nx = k === n ? ex : u * u * x + 2 * u * t * qx + t * t * ex, ny = k === n ? ey : u * u * y + 2 * u * t * qy + t * t * ey;
      out.push(lx, ly, nx, ny);
      lx = nx; ly = ny;
    }
    x = ex; y = ey; i += 5;
  }
  return new Float64Array(out);
}

/** The device px that the bitmap of `saffronText` is relative to. Text that is not turned: the text origin on a
 *  whole px, rounded in the space of the bitmap that the text draws into: the stage, or the bitmap of an object with
 *  filters, whose whole-px origin in device px is `base`. Flash Player scales the device matrix of the text from samples
 *  to px. For SWF 10 and later it rounds the translation with floor(v + 0.5), so a half
 *  goes up. For an older movie it rounds with ROUND (float path), so a half goes to the even px.
 *  Other text: the whole px left of and above it. */
export function origin(t: StaticText, m: Matrix, base: readonly [number, number], version: number): [number, number] {
  const tm = gridMatrix(mul(m, t.matrix), FLASH_GRID);
  const round = version >= 10 ? (v: number) => Math.floor(v + 0.5) : rint;
  return isStraight(tm) ? [round(tm.tx - base[0]) + base[0], round(tm.ty - base[1]) + base[1]] : [Math.floor(tm.tx), Math.floor(tm.ty)];
}

/** A cache key of the bitmap of `saffronText`: the text, the linear part of its device matrix, the part of a px of
 *  its origin when the text is turned, the colours as drawn and the options. It starts with "<text id>|". */
function saffronKey(t: StaticText, m: Matrix, cx: ColorTransform | undefined, o: SaffronOptions): string {
  const tm = gridMatrix(mul(m, t.matrix), FLASH_GRID);
  const free = isStraight(tm) ? '' : `${tm.tx - Math.floor(tm.tx)},${tm.ty - Math.floor(tm.ty)}`;
  return `${t.id}|${tm.a},${tm.b},${tm.c},${tm.d}|${free}|${t.runs.map((r) => cxColor(r.color, cx).join(',')).join(';')}|${o.lcd ? 'lcd' : ''}${o.version > 8 ? 9 : 8}`;
}

/** The bitmaps of `saffronText` of the texts of a movie of SWF version `version` by `saffronKey`, each kept as a `T`
 *  (`make`; `dispose` frees one); null: nothing shows. On a miss with more than `limit` entries, all entries go
 *  first. */
export class SaffronCache<T> {
  private entries = new Map<string, T | null>();
  constructor(
    readonly version: number, private readonly fontOf: (id: number) => Font | undefined,
    private readonly make: (b: SaffronBitmap) => T, private readonly limit: number, private readonly dispose?: (e: T) => void,
  ) {}

  get size(): number { return this.entries.size; }

  /** The bitmap of static text `t` under `m` (twips to device px) and colour transform `cx`, with LCD colour fringes
   *  when `lcd`. */
  get(t: StaticText, csm: Csm, m: Matrix, cx: ColorTransform | undefined, lcd: boolean): T | null {
    const o: SaffronOptions = { lcd, version: this.version };
    const key = saffronKey(t, m, cx, o);
    let e = this.entries.get(key);
    if (e === undefined) {
      if (this.entries.size > this.limit) this.drop(() => true);
      const b = saffronText(t, csm, m, cx, this.fontOf, o);
      e = b ? this.make(b) : null;
      this.entries.set(key, e);
    }
    return e;
  }

  /** Drops the entries whose key `drop` picks. */
  drop(drop: (key: string) => boolean) {
    for (const [k, e] of [...this.entries]) {
      if (!drop(k)) continue;
      if (e !== null) this.dispose?.(e);
      this.entries.delete(k);
    }
  }
}

/**
 * True when Flash Player draws static text `t` under `m` (twips to device px) with Saffron. The plugin splits the
 * device matrix of the text (in samples, 16.16) into the scales sx = |(a, b)| and sy = |(c, d)| and the rotation
 * atan2(b, a), builds the matrix again from them, and uses Saffron only when each of a, b, c, d is within
 * max(16, min(sx, sy) >> 8) of the first. Else it draws the
 * glyph outlines as plain fills: a skewed or a mirrored text.
 */
export function saffronDraws(t: StaticText, m: Matrix): boolean {
  const k = mul(m, t.matrix), u = FLASH_GRID * 65536;
  const a = Math.round(k.a * u), b = Math.round(k.b * u), c = Math.round(k.c * u), d = Math.round(k.d * u);
  const sx = Math.round(Math.hypot(a, b)), sy = Math.round(Math.hypot(c, d));
  if (sx <= 0 || sy <= 0) return false;
  const r = Math.atan2(b, a), cos = Math.cos(r), sin = Math.sin(r);
  const tol = Math.max(16, Math.min(sx, sy) >> 8);
  return Math.abs(sx * cos - a) <= tol && Math.abs(sx * sin - b) <= tol && Math.abs(-sy * sin - c) <= tol && Math.abs(sy * cos - d) <= tol;
}

/** Not turned (nor skewed or mirrored): Flash rounds the pen and fits the glyphs to the px grid. */
function isStraight(tm: Matrix): boolean {
  return Math.abs(tm.b) < 1e-9 && Math.abs(tm.c) < 1e-9 && tm.a > 0 && tm.d > 0;
}

/** LCD: the sum of the distances of the three channels of a px from their weighted mean (LCD_LUMA) is at most this
 *  (of 255). The plugin scales the three distances down to it. This holds for a movie that a SWF 10 or later movie
 *  shows (such as the harness of `swfkit/node/oracle`). Under a SWF 9 host the limit is 0 (grey), up to SWF 8 there is
 *  none. */
const LCD_LIMIT = 32;
/** LCD: the weights of the mean. The plugin has a table of floor(value * weight) for each channel. */
const LCD_LUMA: readonly [number, number, number] = [0.299, 0.587, 0.114];

/** Adds the density of one glyph to `density` (a px that two glyphs cover takes both, as source over) and puts the
 *  colour of the glyph into `data`. `lcd`: red, green and blue take their sample a third of a px left of, at and a
 *  third of a px right of the sample of the px. A px whose distance from the outline is beyond the cutoffs only
 *  needs to know its side, so each row looks only at the edges that it crosses and at the edges near enough to
 *  change a distance: the result is the same as with all edges. */
function cover(g: Glyph, data: Uint8ClampedArray, density: Uint8ClampedArray, X0: number, Y0: number, w: number, lcd: boolean) {
  const span = g.cin - g.cout;
  const k = span > 0 ? 255 / span : 0;
  const al = [0, 0, 0];
  const segs = g.segs, n = segs.length >> 2;
  // the reach of a distance that is not cut off, and a third of a px more for the colour samples of LCD text
  const reach = Math.max(g.cin, -g.cout, 0) + 1;
  const near = new Int32Array(n), cross = new Int32Array(n);
  for (let py = g.box[1]; py < g.box[3]; py++) {
    const v = py + 1;
    let nn = 0, nc = 0;
    for (let i = 0; i < n; i++) {
      const y0 = segs[i * 4 + 1]!, y1 = segs[i * 4 + 3]!;
      if ((y0 > v) !== (y1 > v)) cross[nc++] = i;
      if (Math.min(y0, y1) - reach <= v && v <= Math.max(y0, y1) + reach) near[nn++] = i;
    }
    for (let px = g.box[0]; px < g.box[2]; px++) {
      if (lcd) {
        let sum = 0;
        for (let c = 0; c < 3; c++) {
          const dist = distance(segs, near, nn, cross, nc, px + (c - 1) / 3, v, reach);
          al[c] = dist < g.cout ? 0 : dist >= g.cin ? 255 : rint((dist - g.cout) * k);
          sum += al[c]!;
        }
        if (sum === 0) continue;
        const mean = Math.floor(al[0]! * LCD_LUMA[0]) + Math.floor(al[1]! * LCD_LUMA[1]) + Math.floor(al[2]! * LCD_LUMA[2]);
        const far = Math.abs(al[0]! - mean) + Math.abs(al[1]! - mean) + Math.abs(al[2]! - mean);
        if (far > LCD_LIMIT) for (let c = 0; c < 3; c++) al[c] = mean + Math.trunc(((al[c]! - mean) * LCD_LIMIT) / far);
      } else {
        const dist = distance(segs, near, nn, cross, nc, px, v, reach);
        const val = dist < g.cout ? 0 : dist >= g.cin ? 255 : Math.trunc((dist - g.cout) * k);
        if (val === 0) continue;
        al[0] = al[1] = al[2] = val;
      }
      const o = ((py - Y0) * w + (px - X0)) * 4;
      for (let c = 0; c < 3; c++) {
        const d = density[o + c]!;
        density[o + c] = d + al[c]! - (d * al[c]!) / 255;
        data[o + c] = g.color[c]!;
      }
      density[o + 3] = density[o + 1]!;
      data[o + 3] = g.color[3];
    }
  }
}

/** Signed distance (px, inside positive) from the point to the outline. Inside: the winding number is not 0.
 *  `cross`: the edges that cross row `v`; `near`: the edges within `reach` of it. An edge whose box is farther than
 *  `reach` from the point is left out; with none near the distance is infinite (beyond every cutoff). */
function distance(segs: Float64Array, near: Int32Array, nn: number, cross: Int32Array, nc: number, u: number, v: number, reach: number): number {
  let best = Infinity, wind = 0;
  for (let j = 0; j < nc; j++) {
    const i = cross[j]! * 4, x0 = segs[i]!, y0 = segs[i + 1]!, x1 = segs[i + 2]!, y1 = segs[i + 3]!;
    if (x0 + ((v - y0) * (x1 - x0)) / (y1 - y0) < u) wind += y1 > y0 ? 1 : -1;
  }
  for (let j = 0; j < nn; j++) {
    const i = near[j]! * 4, x0 = segs[i]!, y0 = segs[i + 1]!, x1 = segs[i + 2]!, y1 = segs[i + 3]!;
    if (u < Math.min(x0, x1) - reach || u > Math.max(x0, x1) + reach) continue;
    const ex = x1 - x0, ey = y1 - y0;
    const l = ex * ex + ey * ey;
    let f = l > 0 ? ((u - x0) * ex + (v - y0) * ey) / l : 0;
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    const dx = x0 + f * ex - u, dy = y0 + f * ey - v;
    const q = dx * dx + dy * dy;
    if (q < best) best = q;
  }
  return wind !== 0 ? Math.sqrt(best) : -Math.sqrt(best);
}
