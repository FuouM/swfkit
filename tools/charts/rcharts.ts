// A test chart for the run length of a bitmap span under a colour transform. bun tools/charts/rcharts.ts
// Writes rchart.swf: one frame. Row k (y = 4 + 12 k px, 8 px high): a ground of vertical stripes, grey 200 and 60,
// each k + 1 px wide (row 20: one plain ground of grey 200), and over it the opaque bitmap 160 x 8 px drawn 1:1,
// not smooth, at x = 8 px, under the colour transform of udongein 6131 (m 143/256, add 112, am 229/256).
// Bitmap px: p = (x * 7 + y * 31) & 255.
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20, W = 160, H = 8, ROWS = 21, SW = 176;
const rgba = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const v = (x * 7 + y * 31) & 255;
  rgba.set([v, v, v, 255], (y * W + x) * 4);
}
const m = new Movie(SW, 4 + 12 * ROWS, 12, [255, 255, 255]);
const bmp = m.bitmap(W, H, rgba);
const box = (f: number, x: number, y: number, w: number, h: number): Path => ({ fill: f, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
const paths: Path[] = [];
for (let k = 0; k < ROWS; k++) {
  const y = (4 + 12 * k) * PX;
  if (k === ROWS - 1) { paths.push(box(1, 0, y, SW * PX, H * PX)); continue; }
  for (let x = 0, i = 0; x < SW; x += k + 1, i++) paths.push(box(1 + (i & 1), x * PX, y, Math.min(k + 1, SW - x) * PX, H * PX));
}
const ground = m.shape({ fills: [[200, 200, 200, 255], [60, 60, 60, 255]], lines: [], paths });
const art = m.shape({ fills: [{ bitmap: bmp, m: { sx: PX, sy: PX, tx: 0, ty: 0 }, repeat: false, smooth: false }], lines: [], paths: [box(1, 0, 0, W * PX, H * PX)] });
const cx = [143, 143, 143, 229, 112, 112, 112, 0];
const places: { id: number; m: { tx: number; ty: number }; cx?: number[] }[] = [{ id: ground, m: { tx: 0, ty: 0 } }];
for (let k = 0; k < ROWS; k++) places.push({ id: art, m: { tx: 8 * PX, ty: (4 + 12 * k) * PX }, cx });
m.frame(m.sprite(places));
await Bun.write(out('rchart.swf'), m.bytes());
console.log(`rchart.swf: ${ROWS} rows`);
