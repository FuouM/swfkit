// The JPEG decoder against Flash Player: the fixtures are two images of the test chart `tools/charts/jcharts.ts`
// (4:2:0 and 4:2:2 chroma), and each hash is of the RGB that the Flash Player plugin drew for that image
// (`pve swf oracle`, the bitmap at 1:1, not smooth).
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeJpeg, SwfError } from '../../src/format/index.ts';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

function rgbHash(rgba: Uint8Array): string {
  const rgb = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0; i < rgba.length / 4; i++) rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
  return createHash('sha256').update(rgb).digest('hex');
}

test('a 4:2:0 JPEG decodes to the px of Flash Player', () => {
  const img = decodeJpeg(fixture('flash-420.jpg'), 'test');
  expect([img.width, img.height]).toEqual([128, 64]);
  expect(rgbHash(img.rgba)).toBe('248040c7b932b094500204250332cb5c0049d3cb86489d958c5ebf36b4c8f9a9');
});

test('a 4:2:2 JPEG decodes to the px of Flash Player', () => {
  expect(rgbHash(decodeJpeg(fixture('flash-422.jpg'), 'test').rgba)).toBe('0de6a4f3313ef8ca72b533610c092634217c249ee449e0723fd4e2adbb55211a');
});

test('a progressive JPEG gives a SwfError', () => {
  const d = fixture('flash-420.jpg').slice();
  const sof = d.findIndex((v, i) => v === 0xff && d[i + 1] === 0xc0);
  d[sof + 1] = 0xc2;
  expect(() => decodeJpeg(d, 'test')).toThrow(SwfError);
});
