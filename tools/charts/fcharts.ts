// Test charts for the filters of Flash Player. bun tools/charts/fcharts.ts
// Writes fchart.swf and fchart.json. Each frame is a grid of 10 x 12 cells of 64 x 40 px. The
// object of a cell is at the cell centre (32, 20). Column i has blur width W[i] (frames 0..3).
import { out } from './out';
import { Movie, blurFilter, glowFilter, shadowFilter, type Path } from './swfw';

const PX = 20;
export const W = [1, 2, 3, 4, 5, 8, 16, 2.5, 4.5, 5.25];
const WHITE = [255, 255, 255, 255], BLUE = [0, 0, 255, 255], RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255];
const m = new Movie(640, 480, 12, [0, 0, 0]);
const frames: { name: string; rows: string[] }[] = [];
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
function disc(r: number): Path {
  const k = r * Math.tan(Math.PI / 8), d = r * Math.SQRT1_2;
  return { fill: 1, line: 0, from: [r, 0], pts: [[r, k, d, d], [k, r, 0, r], [-k, r, -d, d], [-r, k, -r, 0], [-r, -k, -d, -d], [-k, -r, 0, -r], [k, -r, d, -d], [r, -k, r, 0]].map((q) => q.map(Math.round)) };
}
const shape = (color: number[], p: Path) => m.shape({ fills: [color], lines: [], paths: [p] });

interface Row { what: string; id: number; dx?: number; dy?: number; filters: (w: number) => number[][] }
function chart(name: string, rows: Row[]) {
  const places: { id: number; m: { tx: number; ty: number }; filters: number[][] }[] = [];
  rows.forEach((r, j) => W.forEach((w, i) => places.push({ id: r.id, m: { tx: (i * 64 + 32) * PX + (r.dx ?? 0), ty: (j * 40 + 20) * PX + (r.dy ?? 0) }, filters: r.filters(w) })));
  m.frame(m.sprite(places));
  frames.push({ name, rows: rows.map((r) => r.what) });
}

// 0: the kernel of a blur. A bar of 1 px in the blur direction is the impulse.
const barV = shape(WHITE, box(0, -4 * PX, PX, 8 * PX)), barV3 = shape(WHITE, box(-PX, -4 * PX, 3 * PX, 8 * PX));
const barH = shape(WHITE, box(-4 * PX, 0, 8 * PX, PX)), dot = shape(WHITE, box(0, 0, PX, PX));
chart('blur', [
  ...[1, 2, 3].map((p): Row => ({ what: `bar 1 px wide, blurX W, ${p} passes`, id: barV, filters: (w) => [blurFilter(w, 0, p)] })),
  ...[5, 10, 15].map((d): Row => ({ what: `the bar at x + ${d} twips, blurX W, 1 pass`, id: barV, dx: d, filters: (w) => [blurFilter(w, 0, 1)] })),
  ...[1, 2, 3].map((p): Row => ({ what: `bar 3 px wide, blurX W, ${p} passes`, id: barV3, filters: (w) => [blurFilter(w, 0, p)] })),
  { what: 'bar 1 px high, blurY W, 1 pass', id: barH, filters: (w) => [blurFilter(0, w, 1)] },
  { what: '1 px dot, blurX = blurY = W, 1 pass', id: dot, filters: (w) => [blurFilter(w, w, 1)] },
  { what: '1 px dot, blurX = blurY = W, 2 passes', id: dot, filters: (w) => [blurFilter(w, w, 2)] },
]);

// 1: a glow (red) around a blue square of 6 px
const sq = shape(BLUE, box(-3 * PX, -3 * PX, 6 * PX, 6 * PX));
const glow = (what: string, s: number, o: { passes?: number; inner?: boolean; knockout?: boolean } = {}, dx = 0, dy = 0): Row =>
  ({ what, id: sq, dx, dy, filters: (w) => [glowFilter(RED, w, w, s, o)] });
chart('glow', [
  glow('strength 1', 1), glow('strength 2', 2), glow('strength 10', 10), glow('strength 0.5', 0.5),
  glow('strength 10, 2 passes', 10, { passes: 2 }), glow('strength 10, inner', 10, { inner: true }), glow('strength 10, knockout', 10, { knockout: true }),
  glow('strength 1, inner', 1, { inner: true }), glow('strength 1, knockout', 1, { knockout: true }),
  glow('strength 10 at + 5 twips', 10, {}, 5, 5), glow('strength 10 at + 10 twips', 10, {}, 10, 10), glow('strength 10 at + 15 twips', 10, {}, 15, 15),
]);

// 2: glows around a blue disc of radius 6 px (edges with coverage)
const ball = shape(BLUE, disc(6 * PX));
const two = (w: number) => [glowFilter(RED, w, w, 10), glowFilter(GREEN, w, w, 10)];
chart('glow-disc', [
  { what: 'red strength 10', id: ball, filters: (w) => [glowFilter(RED, w, w, 10)] },
  { what: 'red strength 1', id: ball, filters: (w) => [glowFilter(RED, w, w, 1)] },
  { what: 'red strength 10, then green strength 10', id: ball, filters: two },
  { what: 'blur only', id: ball, filters: (w) => [blurFilter(w, w, 1)] },
  { what: 'red strength 10 at + 7 twips', id: ball, dx: 7, dy: 7, filters: (w) => [glowFilter(RED, w, w, 10)] },
  { what: 'red strength 1 at + 7 twips', id: ball, dx: 7, dy: 7, filters: (w) => [glowFilter(RED, w, w, 1)] },
  { what: 'red then green at + 13 twips', id: ball, dx: 13, dy: 13, filters: two },
  { what: 'blur only at + 13 twips', id: ball, dx: 13, dy: 13, filters: (w) => [blurFilter(w, w, 1)] },
]);

// 3: a drop shadow (red) of the blue square
const shadow = (what: string, angle: number, dist: number, s: number, o: { inner?: boolean; knockout?: boolean } = {}): Row =>
  ({ what, id: sq, filters: (w) => [shadowFilter(RED, w, w, (angle * Math.PI) / 180, dist, s, o)] });
chart('shadow', [
  shadow('45 degrees, distance 2, strength 10', 45, 2, 10), shadow('45 degrees, distance 2, strength 1', 45, 2, 1),
  shadow('distance 0, strength 1', 45, 0, 1), shadow('0 degrees, distance 3.5, strength 10', 0, 3.5, 10),
  shadow('90 degrees, distance 3.5, strength 10', 90, 3.5, 10), shadow('30 degrees, distance 5, strength 10', 30, 5, 10),
  shadow('45 degrees, distance 2, strength 10, inner', 45, 2, 10, { inner: true }), shadow('45 degrees, distance 2, strength 10, knockout', 45, 2, 10, { knockout: true }),
  shadow('225 degrees, distance 2, strength 10', 225, 2, 10), shadow('45 degrees, distance 2.5, strength 10', 45, 2.5, 10),
]);

// 4..7: the offset of a shadow without blur, strength 1: cell k (row by row) has its own distance or angle
function offsets(name: string, what: string, at: (k: number) => [number, number]) {
  const places: { id: number; m: { tx: number; ty: number }; filters: number[][] }[] = [];
  for (let k = 0; k < 120; k++) {
    const [angle, dist] = at(k);
    places.push({ id: sq, m: { tx: ((k % 10) * 64 + 32) * PX, ty: (Math.floor(k / 10) * 40 + 20) * PX }, filters: [shadowFilter(RED, 1, 1, (angle * Math.PI) / 180, dist, 1)] });
  }
  m.frame(m.sprite(places));
  frames.push({ name, rows: [what] });
}
offsets('offset-0', '0 degrees, distance 0.037 * (k + 1)', (k) => [0, 0.037 * (k + 1)]);
offsets('offset-180', '180 degrees, distance 0.037 * (k + 1)', (k) => [180, 0.037 * (k + 1)]);
offsets('offset-45', '45 degrees, distance 0.037 * (k + 1)', (k) => [45, 0.037 * (k + 1)]);
offsets('offset-angle', 'distance 3, angle 3 * k degrees', (k) => [3 * k, 3]);

await Bun.write(out('fchart.swf'), m.bytes());
await Bun.write(out('fchart.json'), JSON.stringify({ widths: W, cell: [64, 40], frames }, null, 1));
console.log(`${m.frames} frames: ${frames.map((f, i) => `${i} ${f.name}`).join(', ')}`);
