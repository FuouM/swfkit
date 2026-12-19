// Converts a TrueType or OpenType font file into a font of the movie document (`Font` of swfkit/format/doc): one
// closed fill path per glyph in glyph units (y down, 20480 units an em, as DefineFont3), the code point and advance of
// each glyph, ascent, descent and leading. The renderers then draw the text of a mod as they draw the text of a movie.
// Cubic curves (OpenType CFF outlines) become quadratic curves, as Flash keeps only those. Kerning is not kept.
// The output is a TypeScript module that exports the font as `const <name>: Font`.
//
//   bun tools/fonts/font.ts <font file> <out.ts> --name <CONST> --family <font name> [--license <text>] [--chars <text>]
//
// --family: the font name in the output. A font under the SIL Open Font License with a Reserved Font Name needs a
//           new name here, because a subset in another format is a Modified Version.
// --license: the copyright and license line for the header of the output (copy it from the license file).
// --chars: the characters to keep (default: printable ASCII, Latin-1 and common typographic punctuation).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import opentype from 'opentype.js';
import type { Font, PathData } from '../../src/format/doc';

/** Glyph units an em (DefineFont3). */
const EM = 20480;
const DEFAULT_CHARS = [
  ...Array.from({ length: 0x7f - 0x20 }, (_, i) => 0x20 + i),
  ...Array.from({ length: 0x100 - 0xa0 }, (_, i) => 0xa0 + i),
  0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x266a,
].map((c) => String.fromCodePoint(c)).join('');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

/** The quadratic curves (control, end) that follow the cubic curve p0 c1 c2 p3: four pieces, each with the control
 *  point where the tangents of its ends meet as the mid of the two cubic controls says. */
function cubicToQuads(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): number[][] {
  const at = (t: number): [number, number] => {
    const u = 1 - t;
    return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3];
  };
  const slope = (t: number): [number, number] => {
    const u = 1 - t;
    return [3 * u * u * (x1 - x0) + 6 * u * t * (x2 - x1) + 3 * t * t * (x3 - x2), 3 * u * u * (y1 - y0) + 6 * u * t * (y2 - y1) + 3 * t * t * (y3 - y2)];
  };
  const n = 4, out: number[][] = [];
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n, h = t1 - t0;
    const [ax, ay] = at(t0), [bx, by] = at(t1), [dx0, dy0] = slope(t0), [dx1, dy1] = slope(t1);
    // the control of a quadratic piece: the mean of the two points that the end tangents give
    const cx = (ax + (dx0 * h) / 2 + bx - (dx1 * h) / 2) / 2, cy = (ay + (dy0 * h) / 2 + by - (dy1 * h) / 2) / 2;
    out.push([cx, cy, bx, by]);
  }
  return out;
}

/** The outline of `g` as PathData: glyph units at `EM` units an em, y down, every contour closed. */
function glyphPath(g: opentype.Glyph): PathData {
  const out: PathData = [];
  const r = Math.round;
  let sx = 0, sy = 0, x = 0, y = 0, open = false;
  const close = () => {
    if (open && (r(x) !== r(sx) || r(y) !== r(sy))) out.push(1, r(sx), r(sy));
    open = false;
  };
  for (const c of g.getPath(0, 0, EM).commands) {
    switch (c.type) {
      case 'M': close(); out.push(0, r(c.x), r(c.y)); sx = x = c.x; sy = y = c.y; open = true; break;
      case 'L': out.push(1, r(c.x), r(c.y)); x = c.x; y = c.y; break;
      case 'Q': out.push(2, r(c.x1), r(c.y1), r(c.x), r(c.y)); x = c.x; y = c.y; break;
      case 'C':
        for (const [qx, qy, ex, ey] of cubicToQuads(x, y, c.x1, c.y1, c.x2, c.y2, c.x, c.y)) out.push(2, r(qx!), r(qy!), r(ex!), r(ey!));
        x = c.x; y = c.y;
        break;
      case 'Z': close(); break;
    }
  }
  close();
  return out;
}

const [file, outFile] = process.argv.slice(2);
const name = arg('name'), family = arg('family');
if (!file || !outFile || !name || !family) {
  console.error('usage: bun tools/fonts/font.ts <font file> <out.ts> --name <CONST> --family <font name> [--license <text>] [--chars <text>]');
  process.exit(2);
}
const bytes = readFileSync(file);
const src = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const upem = src.unitsPerEm, s = EM / upem;
const font: Font = { kind: 'font', id: 0, name: family, em: EM, bold: false, italic: false, glyphs: [], codes: [], advances: [] };
const missing: string[] = [];
for (const ch of new Set(arg('chars') ?? DEFAULT_CHARS)) {
  const g = src.charToGlyph(ch);
  if (g.index === 0) { missing.push(ch); continue; }
  font.glyphs.push(glyphPath(g));
  font.codes.push(ch.codePointAt(0)!);
  font.advances!.push(Math.round((g.advanceWidth ?? 0) * s));
}
font.ascent = Math.round(src.ascender * s);
font.descent = Math.round(-src.descender * s);
font.leading = Math.round((src.tables.hhea?.lineGap ?? 0) * s);
const license = arg('license');
const header = [
  `// Generated by tools/fonts/font.ts from ${path.basename(file)}. Do not edit: run the tool again.`,
  ...(license ? [`// ${license}`] : []),
  '',
  "import type { Font } from '../../src/format/doc';",
  '',
];
const body = `export const ${name}: Font = {\n${Object.entries(font).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}\n};\n`;
writeFileSync(outFile, header.join('\n') + body);
console.log(`${outFile}: ${font.glyphs.length} glyphs${missing.length ? `, not in the font: ${missing.map((c) => `U+${c.codePointAt(0)!.toString(16).padStart(4, '0')}`).join(' ')}` : ''}`);
