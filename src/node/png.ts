// A PNG encoder for the movie folder and the oracle frames: 8-bit RGBA, no interlace, filter 0 on every row.
import { promisify } from 'node:util';
import { deflate, deflateSync } from 'node:zlib';

/** Top-down RGBA pixels. */
export interface Image { width: number; height: number; data: Uint8Array }

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type: string, body: Uint8Array) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  out.set(body, 8);
  out.writeUInt32BE(Bun.hash.crc32(out.subarray(4, 8 + body.length)) >>> 0, 8 + body.length);
  return out;
}

/** The scanlines of top-down RGBA pixels with filter 0 on every row (so the same pixels give the same bytes). */
function scanlines({ width, height, data }: Image): Buffer {
  const row = width * 4;
  const raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return raw;
}

function pngFile(width: number, height: number, idat: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bit, RGBA, deflate, filter set 0, no interlace
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))]);
}

/** Encode top-down RGBA pixels. */
export function encodePng(img: Image): Buffer {
  return pngFile(img.width, img.height, deflateSync(scanlines(img)));
}

const deflateAsync = promisify(deflate);

/** As `encodePng` (the same bytes), with the compression on a worker thread: a caller that makes many files does not wait for each. */
export async function encodePngAsync(img: Image): Promise<Buffer> {
  return pngFile(img.width, img.height, await deflateAsync(scanlines(img)));
}
