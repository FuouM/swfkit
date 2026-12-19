// A test chart for the bitmap fills of Flash Player. bun tools/charts/bcharts.ts
// Writes bchart.swf and bchart.json: one frame, each row is one box at x = 20 px, 256 px wide,
// with one bitmap fill. The bitmap is 16 x 16 px: a checker of 2 px cells in strong colours, a white row, a black
// column and one px of half alpha. bchart.json has the box of each row in px and the bitmap as numbers.
import { out } from './out';
import { Movie, type BitmapFill, type Mat, type Path } from './swfw';

const PX = 20, X0 = 20, W = 256, N = 16;
export const bitmap = new Uint8Array(N * N * 4);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const cell = ((x >> 1) + (y >> 1)) % 2, i = (y * N + x) * 4;
  let c = cell ? [240, 40, 20] : [20, 60, 230];
  if (y === 5) c = [255, 255, 255];
  if (x === 10) c = [0, 0, 0];
  if (x === 3 && y === 12) c = [0, 255, 0];
  bitmap.set([c[0]!, c[1]!, c[2]!, x === 7 && y === 8 ? 128 : 255], i);
  // a ramp along x on the last two rows: level 16 x + 8
  if (y >= 14) bitmap.set([16 * x + 8, 16 * x + 8, 16 * x + 8, 255], i);
}

/** The bitmap px (0, 0) at (x, y) px, `s` px for a bitmap px, turned by `deg`. */
function at(x: number, y: number, s: number, deg = 0): Mat {
  const a = (deg * Math.PI) / 180;
  return { sx: s * PX * Math.cos(a), r0: s * PX * Math.sin(a), r1: -s * PX * Math.sin(a), sy: s * PX * Math.cos(a), tx: Math.round(x * PX), ty: Math.round(y * PX) };
}
interface Row { what: string; h: number; fill: (y: number) => Omit<BitmapFill, 'bitmap'> }
const row = (what: string, h: number, s: number, o: { dx?: number; dy?: number; deg?: number; smooth?: boolean; repeat?: boolean } = {}): Row =>
  ({ what, h, fill: (y) => ({ m: at(X0 + (o.dx ?? 0), y + (o.dy ?? 0), s, o.deg ?? 0), smooth: o.smooth ?? true, repeat: o.repeat ?? true }) });
export const rows: Row[] = [
  row('smooth, 1 px a px, repeat', 16, 1),
  row('not smooth, 1 px a px, repeat', 16, 1, { smooth: false }),
  row('smooth, 1 px a px at + 0.5 px', 16, 1, { dx: 0.5, dy: 0.5 }),
  row('not smooth, 1 px a px at + 0.5 px', 16, 1, { dx: 0.5, dy: 0.5, smooth: false }),
  row('smooth, 1 px a px at + 0.25 px', 16, 1, { dx: 0.25, dy: 0.25 }),
  row('not smooth, 1 px a px at + 0.25 px', 16, 1, { dx: 0.25, dy: 0.25, smooth: false }),
  row('not smooth, 1 px a px at + 0.75 px', 16, 1, { dx: 0.75, dy: 0.75, smooth: false }),
  row('smooth, 4 px a px', 64, 4),
  row('not smooth, 4 px a px', 64, 4, { smooth: false }),
  row('not smooth, 4 px a px at + 0.5 px', 64, 4, { dx: 0.5, dy: 0.5, smooth: false }),
  row('smooth, 4 px a px, clip (the box starts 8 px before the bitmap)', 64, 4, { dx: 8, repeat: false }),
  row('not smooth, 4 px a px, clip', 64, 4, { dx: 8, repeat: false, smooth: false }),
  row('smooth, 2.5 px a px', 40, 2.5),
  row('not smooth, 2.5 px a px', 40, 2.5, { smooth: false }),
  row('smooth, 0.5 px a px', 8, 0.5),
  row('not smooth, 0.5 px a px', 8, 0.5, { smooth: false }),
  row('smooth, 0.3 px a px', 8, 0.3),
  row('not smooth, 0.3 px a px', 8, 0.3, { smooth: false }),
  row('smooth, 0.75 px a px', 12, 0.75),
  row('smooth, 3 px a px, turned 30 degrees', 48, 3, { deg: 30 }),
  row('not smooth, 3 px a px, turned 30 degrees', 48, 3, { deg: 30, smooth: false }),
  row('smooth, 1 px a px, turned 10 degrees', 16, 1, { deg: 10 }),
];

const GAP = 4;
let y = GAP;
const boxes: { what: string; x: number; y: number; w: number; h: number }[] = [];
const defs: { fill: Omit<BitmapFill, 'bitmap'>; path: Path }[] = [];
for (const r of rows) {
  defs.push({ fill: r.fill(y), path: { fill: 1, line: 0, from: [X0 * PX, y * PX], pts: [[(X0 + W) * PX, y * PX], [(X0 + W) * PX, (y + r.h) * PX], [X0 * PX, (y + r.h) * PX], [X0 * PX, y * PX]] } });
  boxes.push({ what: r.what, x: X0, y, w: W, h: r.h });
  y += r.h + GAP;
}
const m = new Movie(X0 * 2 + W, y, 12, [64, 64, 64]);
const bid = m.bitmap(N, N, bitmap);
m.frame(m.sprite(defs.map((d) => ({ id: m.shape({ fills: [{ ...d.fill, bitmap: bid }], lines: [], paths: [d.path] }), m: { tx: 0, ty: 0 } }))));

await Bun.write(out('bchart.swf'), m.bytes());
await Bun.write(out('bchart.json'), JSON.stringify({ width: m.width, height: m.height, size: N, rows: boxes.map((b, i) => ({ ...b, fill: defs[i]!.fill })) }, null, 1));
console.log(`bchart.swf: ${m.width} x ${m.height}, ${rows.length} rows`);
