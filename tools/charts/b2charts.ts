// A test chart for mirrored and downscaled bitmap fills. bun tools/charts/b2charts.ts
// Writes b2chart.swf and b2chart.json: one frame, each row is one box at x = 20 px, 256 px
// wide, with one smooth bitmap fill (not repeated) of an opaque 64 x 64 bitmap with varied colours. A mirrored row
// has its bitmap px 0 at the right (x) or bottom (y) edge of the bitmap's place.
import { out } from './out';
import { Movie, type Mat, type Path } from './swfw';

const PX = 20, X0 = 20, W = 256, N = 64;
const bitmap = new Uint8Array(N * N * 4);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  bitmap.set([(x * 37 + y * 11) & 255, (x * 5 + y * 29 + ((x * y) & 31)) & 255, (x * 13 ^ y * 7) & 255, 255], (y * N + x) * 4);
}
interface Row { what: string; s: number; mx: boolean; my: boolean; dx: number }
const rows: Row[] = [];
for (const s of [1, 2.5, 0.4868011474609375, 0.5, 0.75]) for (const [mx, my] of [[false, false], [true, false], [false, true]] as const) {
  rows.push({ what: `scale ${s}${mx ? ' mirror x' : ''}${my ? ' mirror y' : ''}`, s, mx, my, dx: 0 });
}
rows.push({ what: 'scale 0.4868 mirror x at +0.35 px', s: 0.4868011474609375, mx: true, my: false, dx: 0.35 });
const GAP = 4;
const layout: { r: Row; y: number; h: number; w: number }[] = [];
let y = GAP;
for (const r of rows) {
  const h = Math.ceil(N * r.s), w = Math.min(W, Math.ceil(N * r.s));
  layout.push({ r, y, h, w });
  y += h + GAP;
}
const m = new Movie(X0 * 2 + W, y, 12, [64, 64, 64]);
const bid = m.bitmap(N, N, bitmap);
const places: { id: number; m: { tx: number; ty: number } }[] = [];
const boxes: { what: string; x: number; y: number; w: number; h: number }[] = [];
for (const { r, y, h, w } of layout) {
  const sx = (r.mx ? -1 : 1) * r.s * PX, sy = (r.my ? -1 : 1) * r.s * PX;
  const tx = Math.round((X0 + r.dx + (r.mx ? N * r.s : 0)) * PX), ty = Math.round((y + (r.my ? N * r.s : 0)) * PX);
  const fm: Mat = { sx, r0: 0, r1: 0, sy, tx, ty };
  const path: Path = { fill: 1, line: 0, from: [X0 * PX, y * PX], pts: [[(X0 + w) * PX, y * PX], [(X0 + w) * PX, (y + h) * PX], [X0 * PX, (y + h) * PX], [X0 * PX, y * PX]] };
  places.push({ id: m.shape({ fills: [{ bitmap: bid, m: fm, smooth: true, repeat: false }], lines: [], paths: [path] }), m: { tx: 0, ty: 0 } });
  boxes.push({ what: r.what, x: X0, y, w, h });
}
m.frame(m.sprite(places));
await Bun.write(out('b2chart.swf'), m.bytes());
await Bun.write(out('b2chart.json'), JSON.stringify({ rows: boxes }, null, 1));
console.log(`b2chart.swf: ${m.width} x ${m.height}, ${rows.length} rows`);
