// The SWF container: header, decompression and the tag list. Static only: swfkit reads a SWF as data and never runs it.
import { constants, inflateSync } from 'node:zlib';
import { Reader, SwfError, type Rect, type Rgba } from './reader.ts';
import { TAG, tagName, type Tag } from './tags.ts';

/** Caps for untrusted files. */
export interface Limits {
  /** Largest uncompressed size in bytes. */
  maxBytes: number;
  /** Largest number of tags (all timelines together). */
  maxTags: number;
}
export const DEFAULT_LIMITS: Limits = { maxBytes: 256 * 1024 * 1024, maxTags: 2_000_000 };

export interface SwfHeader {
  signature: 'FWS' | 'CWS' | 'ZWS';
  version: number;
  /** Stage in twips. */
  stage: Rect;
  fps: number;
  frames: number;
}

export interface SwfFile {
  header: SwfHeader;
  tags: Tag[];
  /** The uncompressed file. */
  data: Uint8Array;
}

/** Reads the header and decompresses. Throws SwfError on anything that is not a well-formed SWF within `limits`. */
export function readSwf(file: Uint8Array, limits: Limits = DEFAULT_LIMITS): SwfFile {
  if (file.length < 8) throw new SwfError('not a SWF file: shorter than 8 bytes');
  const sig = String.fromCharCode(file[0]!, file[1]!, file[2]!);
  if (sig !== 'FWS' && sig !== 'CWS' && sig !== 'ZWS') throw new SwfError(`not a SWF file: signature '${sig}'`);
  const version = file[3]!;
  const length = new Reader(file, 4, 8).u32();
  if (length > limits.maxBytes) throw new SwfError(`uncompressed size ${length} bytes is over the limit of ${limits.maxBytes}`);
  if (length < 8) throw new SwfError(`bad file length ${length}`);
  let data: Uint8Array;
  if (sig === 'FWS') {
    data = file.subarray(0, Math.min(file.length, length));
  } else if (sig === 'CWS') {
    let body: Buffer;
    try {
      // maxOutputLength stops a zip bomb at the size that the header claims
      body = inflateSync(file.subarray(8), { maxOutputLength: length - 8, finishFlush: constants.Z_SYNC_FLUSH }); // a cut stream still reads
    } catch (e) {
      throw new SwfError(`zlib: ${(e as Error).message}`);
    }
    data = new Uint8Array(length);
    data.set(file.subarray(0, 8));
    data.set(body.subarray(0, length - 8), 8);
    data = data.subarray(0, 8 + Math.min(body.length, length - 8));
  } else {
    throw new SwfError('LZMA-compressed SWF (ZWS) is not supported yet: re-save it with zlib compression');
  }

  const r = new Reader(data, 8);
  const stage = r.rect();
  const fps = r.fixed8();
  const frames = r.u16();
  const header: SwfHeader = { signature: sig, version, stage, fps, frames };
  const tags = readTags(data, r.pos, data.length, limits, { n: 0 });
  return { header, tags, data };
}

/** Reads the tag list in `data[start..end)` until an End tag or the end. `count` caps the tags of the whole file. */
export function readTags(data: Uint8Array, start: number, end: number, limits: Limits, count: { n: number }): Tag[] {
  const r = new Reader(data, start, end);
  const tags: Tag[] = [];
  while (r.left >= 2) {
    const offset = r.pos;
    const h = r.u16();
    const code = h >> 6;
    let len = h & 63;
    if (len === 63) len = r.u32();
    if (len > r.left) throw new SwfError(`${tagName(code)} at ${offset}: length ${len} runs past the end (${r.left} left)`);
    if (++count.n > limits.maxTags) throw new SwfError(`more than ${limits.maxTags} tags`);
    const body = r.bytesN(len);
    if (code === TAG.End) break;
    tags.push({ code, body, offset });
  }
  return tags;
}

/** SetBackgroundColor, or white. */
export function backgroundOf(tags: Tag[]): Rgba {
  const t = tags.find((x) => x.code === TAG.SetBackgroundColor);
  return t ? new Reader(t.body).rgb() : [255, 255, 255, 255];
}
