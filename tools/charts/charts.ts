// Test charts for the Flash Player rasteriser. bun tools/charts/charts.ts
// Writes chart.swf and chart.json (what each frame and cell holds). White on black: a px value
// is its coverage. Each frame asks one question; each cell has one offset, so a table of px values is the answer.
import { out } from './out';
import { Movie, type Cap, type Join, type Line, type Mat, type Path } from './swfw';

const PX = 20;
const WHITE = [255, 255, 255, 255];
const m = new Movie(640, 480, 12, [0, 0, 0]);
interface Frame { name: string; what: string; cols: number; rows: number; cw: number; ch: number; col: string; row: string }
const frames: Frame[] = [];
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });

/** A 20 x 20 grid of 24 px cells: column i moves x by i twips, row j moves y by j twips. */
function grid(name: string, what: string, cell: (i: number, j: number, x: number, y: number) => { paths?: Path[]; place?: { id: number; m: Mat } }) {
  const paths: Path[] = [], places: { id: number; m: Mat }[] = [];
  for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) {
    const c = cell(i, j, i * 24 * PX + 6 * PX, j * 24 * PX + 6 * PX);
    if (c.paths) paths.push(...c.paths);
    if (c.place) places.push(c.place);
  }
  if (paths.length) places.push({ id: m.shape({ fills: [WHITE], lines: [], paths }), m: { tx: 0, ty: 0 } });
  m.frame(m.sprite(places));
  frames.push({ name, what, cols: 20, rows: 20, cw: 24, ch: 24, col: 'x + i twips', row: 'y + j twips' });
}

// 0: the offset is in the shape's own points
grid('rect-shape', '12 px square, offset in the shape points', (i, j, x, y) => ({ paths: [box(x + i, y + j, 12 * PX, 12 * PX)] }));
// 1: the offset is in the matrix of the placement
const unit = m.shape({ fills: [WHITE], lines: [], paths: [box(0, 0, 12 * PX, 12 * PX)] });
grid('rect-place', '12 px square at 0, offset in the place matrix', (i, j, x, y) => ({ place: { id: unit, m: { tx: x + i, ty: y + j } } }));
// 2: two levels: the sprite has i twips, the shape in it j twips, on both axes
const inner = Array.from({ length: 20 }, (_, j) => m.sprite([{ id: unit, m: { tx: j, ty: j } }]));
grid('rect-nested', 'sprite at +i twips (x and y), the square in it at +j twips (x and y)', (i, j, x, y) => ({ place: { id: inner[j]!, m: { tx: x + i, ty: y + i } } }));
// 3: a slanted edge, with corners off the sample grid
grid('tri-shape', 'triangle (0,0) (233,0) (0,137) twips, offset in the shape points', (i, j, x, y) => ({
  paths: [{ fill: 1, line: 0, from: [x + i, y + j], pts: [[x + i + 233, y + j], [x + i, y + j + 137], [x + i, y + j]] }],
}));
// 4: curves
function disc(cx: number, cy: number, r: number): Path {
  const pts: number[][] = [];
  for (let a = 0; a < 8; a++) {
    const t0 = ((a + 0.5) * Math.PI) / 4, t1 = ((a + 1) * Math.PI) / 4, rc = r / Math.cos(Math.PI / 8);
    pts.push([Math.round(cx + rc * Math.cos(t0)), Math.round(cy + rc * Math.sin(t0)), Math.round(cx + r * Math.cos(t1)), Math.round(cy + r * Math.sin(t1))]);
  }
  return { fill: 1, line: 0, from: [cx + r, cy], pts };
}
grid('disc-shape', 'disc of radius 5.15 px (8 curves), offset in the shape points', (i, j, x, y) => ({ paths: [disc(x + i + 120, y + j + 120, 103)] }));
// 5: a scaled placement
const small = m.shape({ fills: [WHITE], lines: [], paths: [box(0, 0, 10 * PX, 10 * PX)] });
grid('rect-scale', '10 px square placed with scale 1.3 and the offset in the matrix', (i, j, x, y) => ({ place: { id: small, m: { tx: x + i, ty: y + j, sx: 1.3, sy: 1.3 } } }));

const WIDTHS = [1, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100];
/** 20 columns of 32 px (x and y move by i twips), one row of 40 px for each width. */
function strokes(name: string, what: string, line: Omit<Line, 'width'>, cell: (x: number, y: number) => Omit<Path, 'fill' | 'line'>[], fill = false) {
  const paths: Path[] = [];
  WIDTHS.forEach((_, r) => {
    for (let i = 0; i < 20; i++) for (const p of cell(i * 32 * PX + i, r * 40 * PX + i)) paths.push({ ...p, fill: fill ? 1 : 0, line: r + 1 });
  });
  m.frame(m.sprite([{ id: m.shape({ fills: fill ? [[96, 96, 96, 255]] : [], lines: WIDTHS.map((width) => ({ ...line, width })), paths }), m: { tx: 0, ty: 0 } }]));
  frames.push({ name, what, cols: 20, rows: WIDTHS.length, cw: 32, ch: 40, col: 'x and y + i twips', row: `width ${WIDTHS.join(', ')} twips` });
}
const hv = (x: number, y: number): Omit<Path, 'fill' | 'line'>[] => [
  { from: [x + 3 * PX, y + 10 * PX], pts: [[x + 17 * PX, y + 10 * PX]] },
  { from: [x + 24 * PX, y + 4 * PX], pts: [[x + 24 * PX, y + 36 * PX]] },
];
const outline = (x: number, y: number): Omit<Path, 'fill' | 'line'>[] => [
  { from: [x + 8 * PX, y + 8 * PX], pts: [[x + 22 * PX, y + 8 * PX], [x + 22 * PX, y + 30 * PX], [x + 8 * PX, y + 30 * PX], [x + 8 * PX, y + 8 * PX]] },
];
const line = (cap: Cap, join: Join, hint = false): Omit<Line, 'width'> => ({ cap, join, hint, miter: 3 });
strokes('line-round', 'horizontal line at y 10 px (x 3..17) and vertical line at x 24 px (y 4..36), round caps', line('round', 'round'), hv);
strokes('line-none', 'the same lines, no caps', line('none', 'round'), hv);
strokes('line-square', 'the same lines, square caps', line('square', 'round'), hv);
strokes('line-hint', 'the same lines, round caps, pixel hinting', line('round', 'round', true), hv);
strokes('box-round', 'closed outline (8,8)..(22,30) px, round joins', line('round', 'round'), outline);
strokes('box-miter', 'the same outline, miter joins (limit 3)', line('none', 'miter'), outline);
strokes('box-hint', 'the same outline, round joins, pixel hinting', line('round', 'round', true), outline);
strokes('line-diag', 'line (3,4)..(27,34) px, round caps', line('round', 'round'), (x, y) => [{ from: [x + 3 * PX, y + 4 * PX], pts: [[x + 27 * PX, y + 34 * PX]] }]);
strokes('box-fill', 'the outline with a grey (96) fill under it, round joins', line('round', 'round'), outline, true);

await Bun.write(out('chart.swf'), m.bytes());
await Bun.write(out('chart.json'), JSON.stringify({ frames }, null, 1));
console.log(`${m.frames} frames: ${frames.map((f, i) => `${i} ${f.name}`).join(', ')}`);
