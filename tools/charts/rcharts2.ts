// Which edges split a span run of Flash Player. bun tools/charts/rcharts2.ts -> rchart2.swf
// Row k (y = 4 + 12 k px, 8 px high): the bitmap of rcharts.ts (160 x 8, cx of udongein 6131) at x = 8 px over grey 200.
// All grounds are grey 200, so every px has the same colour below: only the run lengths change the result.
//  0 stripes 20 px of two fills (both 200), edges on whole px
//  1 the same, edges at + 0.5 px
//  2 the same, edges at + 0.25 px
//  3 slanted edges: x at the top, x + 3 px at the bottom
//  4 plain ground, and stripes 20 px with alpha 0 ABOVE the bitmap
//  5 stripes 20 px, then a plain opaque grey 200 box over them, then the bitmap
//  6 plain ground with hairlines (grey 200, 1 px wide, at x = 20 i + 0.5) below the bitmap
//  7 plain ground (control)
//  8 stripes 20 px of two fills (both 200), edges at + 0.75 px
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20, W = 160, H = 8, ROWS = 9, SW = 176, S = 20;
const rgba = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const v = (x * 7 + y * 31) & 255;
  rgba.set([v, v, v, 255], (y * W + x) * 4);
}
const m = new Movie(SW, 4 + 12 * ROWS, 12, [255, 255, 255]);
const bmp = m.bitmap(W, H, rgba);
const quad = (f: number, x0: number, x1: number, y: number, slant: number): Path =>
  ({ fill: f, line: 0, from: [x0, y], pts: [[x1, y], [x1 + slant, y + H * PX], [x0 + slant, y + H * PX], [x0, y]] });
const stripes = (k: number, off: number, slant = 0, f0 = 1): Path[] => {
  const y = (4 + 12 * k) * PX, ps: Path[] = [];
  for (let x = -S, i = 0; x < SW + S; x += S, i++) ps.push(quad(f0 + (i & 1), Math.round((x + off) * PX), Math.round((x + S + off) * PX), y, slant * PX));
  return ps;
};
const plain = (k: number, f = 1): Path => quad(f, 0, SW * PX, (4 + 12 * k) * PX, 0);
const G: [number, number, number, number] = [200, 200, 200, 255];
const below = m.shape({ fills: [G, G], lines: [], paths: [
  ...stripes(0, 0), ...stripes(1, 0.5), ...stripes(2, 0.25), ...stripes(3, 0, 3), plain(4), ...stripes(5, 0), plain(6), plain(7), ...stripes(8, 0.75),
] });
const cover5 = m.shape({ fills: [G], lines: [], paths: [plain(5)] });
const lines6 = m.shape({ fills: [], lines: [{ width: PX, color: G, cap: 'none' }], paths: Array.from({ length: SW / S }, (_, i): Path => ({ fill: 0, line: 1, from: [Math.round((i * S + 0.5) * PX), (4 + 12 * 6) * PX], pts: [[Math.round((i * S + 0.5) * PX), (4 + 12 * 6 + H) * PX]] })) });
const above4 = m.shape({ fills: [[255, 0, 0, 0], [0, 0, 255, 0]], lines: [], paths: stripes(4, 0) });
const art = m.shape({ fills: [{ bitmap: bmp, m: { sx: PX, sy: PX, tx: 0, ty: 0 }, repeat: false, smooth: false }], lines: [], paths: [quad(1, 0, W * PX, 0, 0)] });
const cx = [143, 143, 143, 229, 112, 112, 112, 0];
const places: { id: number; m: { tx: number; ty: number }; cx?: number[] }[] = [
  { id: below, m: { tx: 0, ty: 0 } }, { id: cover5, m: { tx: 0, ty: 0 } }, { id: lines6, m: { tx: 0, ty: 0 } },
];
for (let k = 0; k < ROWS; k++) places.push({ id: art, m: { tx: 8 * PX, ty: (4 + 12 * k) * PX }, cx });
places.push({ id: above4, m: { tx: 0, ty: 0 } });
m.frame(m.sprite(places));
await Bun.write(out('rchart2.swf'), m.bytes());
console.log(`rchart2.swf: ${ROWS} rows`);
