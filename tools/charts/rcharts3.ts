// More run-split rules. bun tools/charts/rcharts3.ts -> rchart3.swf. Rows as rcharts2.ts (bitmap at x = 8 px
// over grey 200, cx of udongein 6131); stripes are 17 px wide, edges on whole px.
//  0 plain ground, stripes of black alpha 1 (1/255) ABOVE the bitmap
//  1 plain ground, stripes alpha 0 BELOW the bitmap
//  2 stripes below, then a plain grey 200 cover at alpha 128 between them and the bitmap
//  3 stripes below (control)
//  4 plain ground, stripes alpha 1 BELOW the bitmap
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20, W = 160, H = 8, ROWS = 5, SW = 176, S = 17;
const rgba = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const v = (x * 7 + y * 31) & 255;
  rgba.set([v, v, v, 255], (y * W + x) * 4);
}
const m = new Movie(SW, 4 + 12 * ROWS, 12, [255, 255, 255]);
const bmp = m.bitmap(W, H, rgba);
const quad = (f: number, x0: number, x1: number, y: number): Path =>
  ({ fill: f, line: 0, from: [x0, y], pts: [[x1, y], [x1, y + H * PX], [x0, y + H * PX], [x0, y]] });
const stripes = (k: number): Path[] => {
  const y = (4 + 12 * k) * PX, ps: Path[] = [];
  for (let x = 0, i = 0; x < SW; x += S, i++) ps.push(quad(1 + (i & 1), x * PX, Math.min(SW, x + S) * PX, y));
  return ps;
};
const plain = (k: number, f = 1): Path => quad(f, 0, SW * PX, (4 + 12 * k) * PX);
const G = [200, 200, 200, 255];
const below = m.shape({ fills: [G, G], lines: [], paths: [plain(0), plain(1), ...stripes(2), ...stripes(3), plain(4)] });
const zero1 = m.shape({ fills: [[255, 0, 0, 0], [0, 0, 255, 0]], lines: [], paths: stripes(1) });
const one4 = m.shape({ fills: [[0, 0, 0, 1], [0, 0, 0, 1]], lines: [], paths: stripes(4) });
const half2 = m.shape({ fills: [[200, 200, 200, 128]], lines: [], paths: [plain(2)] });
const one0 = m.shape({ fills: [[0, 0, 0, 1], [0, 0, 0, 1]], lines: [], paths: stripes(0) });
const art = m.shape({ fills: [{ bitmap: bmp, m: { sx: PX, sy: PX, tx: 0, ty: 0 }, repeat: false, smooth: false }], lines: [], paths: [quad(1, 0, W * PX, 0)] });
const cx = [143, 143, 143, 229, 112, 112, 112, 0];
const places: { id: number; m: { tx: number; ty: number }; cx?: number[] }[] = [below, zero1, one4, half2].map((id) => ({ id, m: { tx: 0, ty: 0 } }));
for (let k = 0; k < ROWS; k++) places.push({ id: art, m: { tx: 8 * PX, ty: (4 + 12 * k) * PX }, cx });
places.push({ id: one0, m: { tx: 0, ty: 0 } });
m.frame(m.sprite(places));
await Bun.write(out('rchart3.swf'), m.bytes());
console.log(`rchart3.swf: ${ROWS} rows`);
