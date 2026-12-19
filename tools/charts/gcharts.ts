// A test chart for the gradients of Flash Player. bun tools/charts/gcharts.ts
// Writes gchart.swf and gchart.json: 296 px wide, one frame. Each row is one box at x = 20 px,
// 256 px wide, with one gradient fill. gchart.json has the box of each row in px.
import { out } from './out';
import { Movie, type Gradient, type Mat, type Path } from './swfw';

const PX = 20, X0 = 20, W = 256;
const BW = [[0, 0, 0, 0, 255], [255, 255, 255, 255, 255]];
/** The matrix of a gradient along x that is `span` px long from `x` px, turned by `deg` around its centre (cx, cy). */
function lin(x: number, span: number, cy = 0, deg = 0): Mat {
  const s = (span * PX) / 32768, a = (deg * Math.PI) / 180;
  return { sx: s * Math.cos(a), r0: s * Math.sin(a), r1: -s * Math.sin(a), sy: s * Math.cos(a), tx: Math.round((x + span / 2) * PX), ty: Math.round(cy * PX) };
}
const rad = (cx: number, cy: number, r: number): Mat => ({ sx: (2 * r * PX) / 32768, sy: (2 * r * PX) / 32768, tx: cx * PX, ty: cy * PX });

interface Row { what: string; h: number; fill: (y: number) => Gradient }
const L = (what: string, m: (y: number) => Mat, stops = BW, o: Partial<Gradient> = {}): Row => ({ what, h: 12, fill: (y) => ({ kind: 0x10, m: m(y), stops, ...o }) });
const R = (what: string, kind: number, r: number, o: Partial<Gradient> = {}, stops = BW): Row =>
  ({ what, h: 32, fill: (y) => ({ kind, m: rad(X0 + W / 2, y + 16, r), stops, ...o }) });
export const rows: Row[] = [
  L('linear 256 px (1 index a px)', () => lin(X0, 256)),
  L('linear 128 px (2 indexes a px)', () => lin(X0, 128)),
  L('linear 512 px (half an index a px)', () => lin(X0, 512)),
  L('linear 512 px from x - 0.5 px', () => lin(X0 - 0.5, 512)),
  L('linear 512 px from x - 1.25 px', () => lin(X0 - 1.25, 512)),
  L('linear 256 px, stops red at 64 and blue at 191', () => lin(X0, 256), [[64, 255, 0, 0, 255], [191, 0, 0, 255, 255]]),
  L('linear 256 px, alpha 0 to 255 of (200, 100, 50)', () => lin(X0, 256), [[0, 200, 100, 50, 0], [255, 200, 100, 50, 255]]),
  L('linear 256 px, 3 stops at 0, 100, 255', () => lin(X0, 256), [[0, 0, 0, 0, 255], [100, 10, 200, 30, 255], [255, 250, 20, 220, 255]]),
  L('linear 256 px, (100, 90, 80) to (110, 100, 90)', () => lin(X0, 256), [[0, 100, 90, 80, 255], [255, 110, 100, 90, 255]]),
  L('linear 64 px from x + 96, reflect', () => lin(X0 + 96, 64), BW, { spread: 1 }),
  L('linear 64 px from x + 96, repeat', () => lin(X0 + 96, 64), BW, { spread: 2 }),
  L('linear 256 px, linear RGB', () => lin(X0, 256), BW, { linearRgb: true }),
  { what: 'linear 128 px along y (2 indexes a px), the box is its middle 12 px', h: 12, fill: () => ({ kind: 0x10, m: lin(0, 128, 0, 90), stops: BW }) },
  { what: 'linear 256 px turned 30 degrees', h: 32, fill: (y) => ({ kind: 0x10, m: lin(X0, 256, y + 16, 30), stops: BW }) },
  R('radial r 128 px', 0x12, 128),
  R('radial r 64 px', 0x12, 64),
  R('radial r 32 px, reflect', 0x12, 32, { spread: 1 }),
  R('radial r 32 px, repeat', 0x12, 32, { spread: 2 }),
  R('focal 0.5, r 128 px', 0x13, 128, { focal: 0.5 }),
  R('focal -0.75, r 64 px, reflect', 0x13, 64, { focal: -0.75, spread: 1 }),
  R('radial r 128 px, (100, 90, 80) to (110, 100, 90)', 0x12, 128, {}, [[0, 100, 90, 80, 255], [255, 110, 100, 90, 255]]),
  L('linear 64 px from x + 96, pad', () => lin(X0 + 96, 64)),
  L('linear 128 px from x, repeat', () => lin(X0, 128), BW, { spread: 2 }),
  L('linear 128 px from x, reflect', () => lin(X0, 128), BW, { spread: 1 }),
  L('linear 512 px from x - 1.25 px, repeat', () => lin(X0 - 1.25, 512), BW, { spread: 2 }),
  L('linear 32 px from x + 96, pad', () => lin(X0 + 96, 32)),
  L('linear 32 px from x + 96, repeat', () => lin(X0 + 96, 32), BW, { spread: 2 }),
  R('radial r 32 px, pad', 0x12, 32),
  R('radial r 128 px, reflect', 0x12, 128, { spread: 1 }),
  R('radial r 128 px, repeat', 0x12, 128, { spread: 2 }),
  R('focal 0.5, r 128 px, repeat', 0x13, 128, { focal: 0.5, spread: 2 }),
];

const GAP = 4;
let y = GAP;
const boxes: { what: string; x: number; y: number; w: number; h: number }[] = [];
const paths: Path[] = [], fills: Gradient[] = [];
for (const r of rows) {
  const f = r.fill(y);
  // the row of the gradient along y: its centre is the centre of the box
  if (r.what.includes('along y')) { f.m.tx = (X0 + W / 2) * PX; f.m.ty = (y + r.h / 2) * PX; }
  fills.push(f);
  paths.push({ fill: fills.length, line: 0, from: [X0 * PX, y * PX], pts: [[(X0 + W) * PX, y * PX], [(X0 + W) * PX, (y + r.h) * PX], [X0 * PX, (y + r.h) * PX], [X0 * PX, y * PX]] });
  boxes.push({ what: r.what, x: X0, y, w: W, h: r.h });
  y += r.h + GAP;
}
const m = new Movie(X0 * 2 + W, y, 12, [0, 0, 0]);
// one shape for each row: a style table of one fill
const places = fills.map((f, i) => ({ id: m.shape({ fills: [f], lines: [], paths: [{ ...paths[i]!, fill: 1 }] }), m: { tx: 0, ty: 0 } }));
m.frame(m.sprite(places));

await Bun.write(out('gchart.swf'), m.bytes());
await Bun.write(out('gchart.json'), JSON.stringify({ width: m.width, height: m.height, rows: boxes }, null, 1));
console.log(`gchart.swf: ${m.width} x ${m.height}, ${rows.length} rows`);
