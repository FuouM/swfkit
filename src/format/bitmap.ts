// Bitmaps: DefineBits (+ JPEGTables), DefineBitsJPEG2/3/4, DefineBitsLossless 1/2. The lossless ones decode here to RGBA.
// JPEG data stays JPEG (the importer decodes it with jpeg.ts, as Flash Player does); its alpha plane (JPEG3/4) decodes here.
import { inflateSync } from 'node:zlib';
import { Reader, SwfError } from './reader.ts';

export interface Bitmap {
  kind: 'bitmap';
  id: number;
  width: number;
  height: number;
  /** `rgba`: `data` is straight (not premultiplied) RGBA pixels, top-down. Else `data` is the file. */
  format: 'jpeg' | 'png' | 'gif' | 'rgba';
  data: Uint8Array;
  /** JPEG3/4: one alpha byte per pixel, top-down. The JPEG colours are premultiplied by it. */
  alpha?: Uint8Array;
  /** DefineBits: the JPEG tables come from the file's JPEGTables tag (`data` has them joined). */
  shared?: true;
}

/** The largest bitmap side that swfkit takes (Flash Player 10 takes 8191). */
const MAX_SIDE = 8191;

function inflate(data: Uint8Array, expect: number, what: string): Uint8Array {
  try {
    return inflateSync(data, { maxOutputLength: Math.max(1, expect) });
  } catch (e) {
    throw new SwfError(`${what}: zlib: ${(e as Error).message}`);
  }
}

/** Strips the bad FFD9FFD8 marker pair that old Flash writes at the start of JPEG data. */
function cleanJpeg(d: Uint8Array): Uint8Array {
  let at = 0;
  while (d[at] === 0xff && d[at + 1] === 0xd9 && d[at + 2] === 0xff && d[at + 3] === 0xd8) at += 4;
  return d.subarray(at);
}

/** Joins JPEGTables and DefineBits data into one JPEG file: tables without their EOI, image without its SOI. */
function joinJpeg(tables: Uint8Array | undefined, image: Uint8Array): Uint8Array {
  const img = cleanJpeg(image);
  if (!tables || tables.length < 4) return img;
  let t = cleanJpeg(tables);
  if (t[t.length - 2] === 0xff && t[t.length - 1] === 0xd9) t = t.subarray(0, t.length - 2);
  const i = img[0] === 0xff && img[1] === 0xd8 ? img.subarray(2) : img;
  const out = new Uint8Array(t.length + i.length);
  out.set(t);
  out.set(i, t.length);
  return out;
}

/** Width and height from the first SOF marker of a JPEG. */
function jpegSize(d: Uint8Array): { width: number; height: number } {
  let p = 2;
  while (p + 9 < d.length) {
    if (d[p] !== 0xff) { p++; continue; }
    const m = d[p + 1]!;
    if (m === 0xff) { p++; continue; }
    if (m === 0xd8 || m === 0xd9 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
    const len = (d[p + 2]! << 8) | d[p + 3]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (d[p + 5]! << 8) | d[p + 6]!, width: (d[p + 7]! << 8) | d[p + 8]! };
    }
    p += 2 + len;
  }
  throw new SwfError('JPEG without a frame header');
}

function sizeOf(data: Uint8Array): { format: Bitmap['format']; width: number; height: number } {
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    const r = new DataView(data.buffer, data.byteOffset);
    return { format: 'png', width: r.getUint32(16), height: r.getUint32(20) };
  }
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) {
    return { format: 'gif', width: data[6]! | (data[7]! << 8), height: data[8]! | (data[9]! << 8) };
  }
  return { format: 'jpeg', ...jpegSize(data) };
}

function checkSide(id: number, w: number, h: number) {
  if (w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE) throw new SwfError(`bitmap ${id}: size ${w}x${h} is out of range`);
}

/** DefineBits: the JPEG needs the file's JPEGTables. */
export function readBits(body: Uint8Array, tables: Uint8Array | undefined): Bitmap {
  const r = new Reader(body);
  const id = r.u16();
  const data = joinJpeg(tables, r.rest());
  const s = jpegSize(data);
  checkSide(id, s.width, s.height);
  return { kind: 'bitmap', id, format: 'jpeg', data, ...s, shared: true };
}

/** DefineBitsJPEG2 (`version` 2), 3 or 4. */
export function readJpeg(body: Uint8Array, version: number): Bitmap {
  const r = new Reader(body);
  const id = r.u16();
  const alphaOffset = version >= 3 ? r.u32() : r.left;
  if (version === 4) r.u16(); // deblocking
  const image = cleanJpeg(r.bytesN(alphaOffset));
  const s = sizeOf(image);
  checkSide(id, s.width, s.height);
  const bmp: Bitmap = { kind: 'bitmap', id, ...s, data: image };
  if (version >= 3 && s.format === 'jpeg' && r.left > 0) {
    const a = inflate(r.rest(), s.width * s.height, `bitmap ${id} alpha`);
    if (a.length === s.width * s.height) bmp.alpha = a;
  }
  return bmp;
}

/** DefineBitsLossless (`version` 1) or DefineBitsLossless2 (`version` 2): decoded to straight RGBA. */
export function readLossless(body: Uint8Array, version: number): Bitmap {
  const r = new Reader(body);
  const id = r.u16();
  const fmt = r.u8();
  const width = r.u16(), height = r.u16();
  checkSide(id, width, height);
  const alpha = version === 2;
  const out = new Uint8Array(width * height * 4);
  if (fmt === 3) {
    const colors = r.u8() + 1;
    const ce = alpha ? 4 : 3;
    const stride = (width + 3) & ~3;
    const d = inflate(r.rest(), colors * ce + stride * height, `bitmap ${id}`);
    if (d.length < colors * ce + stride * height) throw new SwfError(`bitmap ${id}: pixel data is short`);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = d[colors * ce + y * stride + x]!;
        const o = (y * width + x) * 4;
        if (c >= colors) continue;
        out[o] = d[c * ce]!; out[o + 1] = d[c * ce + 1]!; out[o + 2] = d[c * ce + 2]!;
        out[o + 3] = alpha ? d[c * ce + 3]! : 255;
      }
    }
    if (alpha) unpremultiply(out);
  } else if (fmt === 4 && !alpha) {
    const stride = (width * 2 + 3) & ~3;
    const d = inflate(r.rest(), stride * height, `bitmap ${id}`);
    if (d.length < stride * height) throw new SwfError(`bitmap ${id}: pixel data is short`);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const v = (d[y * stride + x * 2]! << 8) | d[y * stride + x * 2 + 1]!;
        const o = (y * width + x) * 4;
        out[o] = ((v >> 10) & 31) * 255 / 31; out[o + 1] = ((v >> 5) & 31) * 255 / 31; out[o + 2] = (v & 31) * 255 / 31; out[o + 3] = 255;
      }
    }
  } else if (fmt === 5) {
    const d = inflate(r.rest(), width * height * 4, `bitmap ${id}`);
    if (d.length < width * height * 4) throw new SwfError(`bitmap ${id}: pixel data is short`);
    for (let i = 0; i < width * height; i++) {
      out[i * 4] = d[i * 4 + 1]!; out[i * 4 + 1] = d[i * 4 + 2]!; out[i * 4 + 2] = d[i * 4 + 3]!;
      out[i * 4 + 3] = alpha ? d[i * 4]! : 255;
    }
    if (alpha) unpremultiply(out);
  } else {
    throw new SwfError(`bitmap ${id}: lossless format ${fmt} is not known`);
  }
  return { kind: 'bitmap', id, width, height, format: 'rgba', data: out };
}

/** True when every px of `b` has alpha 255: a JPEG without an alpha plane (or with one of 255 only), or lossless
 *  data with no px below 255. PNG and GIF data are not decoded here: false. */
export function bitmapOpaque(b: Bitmap): boolean {
  if (b.format === 'jpeg') return !b.alpha || b.alpha.every((a) => a === 255);
  if (b.format !== 'rgba') return false;
  for (let i = 3; i < b.data.length; i += 4) if (b.data[i] !== 255) return false;
  return true;
}

/** True when Flash Player can make the half-size bitmap of `b` by decoding its JPEG at half size (as
 *  Flash Player does it): an opaque JPEG with even sides (a bitmap with an odd side has no half-size bitmap) and its own tables. A
 *  DefineBits JPEG (`shared`) gets the half of its full bitmap (measured). */
export function jpegHalf(b: Bitmap): boolean {
  return b.format === 'jpeg' && !b.shared && bitmapOpaque(b) && b.width % 2 === 0 && b.height % 2 === 0;
}

/** Premultiplied RGBA to straight RGBA, in place. */
export function unpremultiply(p: Uint8Array) {
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3]!;
    if (a === 0 || a === 255) continue;
    p[i] = Math.min(255, Math.round((p[i]! * 255) / a));
    p[i + 1] = Math.min(255, Math.round((p[i + 1]! * 255) / a));
    p[i + 2] = Math.min(255, Math.round((p[i + 2]! * 255) / a));
  }
}
