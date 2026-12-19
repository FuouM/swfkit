// A test chart for colour transforms on bitmap fills. bun tools/charts/xcharts.ts
// Writes xchart.swf: one frame, 10 rows. Each row: the bitmap 64 x 8 px drawn 1:1, not smooth,
// over black at x = 16 and over white at x = 96 px, y = 8 + 16 k px. Bitmap rows 0-3: opaque grey ramp 0..252 (x * 4);
// rows 4-7: the same grey with alpha 255 - x * 4. Each chart row has its own colour transform (xchart.json).
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20, W = 64, H = 8;
const rgba = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = (y * W + x) * 4, v = x * 4;
  rgba.set([v, v, v, y < 4 ? 255 : 255 - x * 4], i);
}
// rm gm bm am (8.8), ra ga ba aa
const cxs: number[][] = [
  [256, 256, 256, 256, 0, 0, 0, 0],
  [227, 227, 227, 161, 29, 29, 29, 0],
  [256, 256, 256, 161, 0, 0, 0, 0],
  [227, 227, 227, 256, 0, 0, 0, 0],
  [256, 256, 256, 256, 29, 29, 29, 0],
  [256, 256, 256, 256, -50, -50, -50, 0],
  [200, 150, 100, 256, 10, 20, 30, 0],
  [256, 256, 256, 256, 0, 0, 0, -60],
  [256, 256, 256, 200, 0, 0, 0, 40],
  [300, 256, 256, 256, 0, 0, 0, 0],
];
const m = new Movie(176, 8 + 16 * cxs.length, 12, [0, 0, 0]);
const bmp = m.bitmap(W, H, rgba);
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
const white = m.shape({ fills: [[255, 255, 255, 255]], lines: [], paths: [box(88 * PX, 0, 88 * PX, (8 + 16 * cxs.length) * PX)] });
const art = m.shape({ fills: [{ bitmap: bmp, m: { sx: PX, sy: PX, tx: 0, ty: 0 }, repeat: false, smooth: false }], lines: [], paths: [box(0, 0, W * PX, H * PX)] });
const places: { id: number; m: { tx: number; ty: number }; cx?: number[] }[] = [{ id: white, m: { tx: 0, ty: 0 } }];
cxs.forEach((cx, k) => {
  for (const x of [16, 96]) places.push({ id: art, m: { tx: x * PX, ty: (8 + 16 * k) * PX }, cx });
});
m.frame(m.sprite(places));
await Bun.write(out('xchart.swf'), m.bytes());
await Bun.write(out('xchart.json'), JSON.stringify({ cxs }));
console.log(`xchart.swf: ${cxs.length} rows`);
