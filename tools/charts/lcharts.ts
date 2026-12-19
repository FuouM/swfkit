// A test chart for blend mode "layer" with an alpha colour transform. bun tools/charts/lcharts.ts
// Writes lchart.swf: 240 x 120 px, 1 frame, 10 rows of 12 px, 20 cells of 12 px.
// A row is one sprite that holds 10 squares (the colours of COLOURS), placed two times: at x = 0 over the black
// stage and at x = 120 px over a square of GROUND. Rows go in pairs: the same alpha without a blend mode, then with
// blend mode layer.
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20, CELL = 12;
export const COLOURS = [
  [255, 255, 255, 255], [255, 0, 0, 255], [200, 100, 50, 255], [128, 128, 128, 255], [17, 99, 201, 255],
  [1, 2, 3, 255], [250, 251, 252, 255], [60, 130, 255, 255], [200, 100, 50, 128], [255, 255, 255, 128],
];
export const GROUND = [200, 120, 40, 255];
/** Alpha of each pair of rows, in 1/256 (undefined: no colour transform). */
export const ALPHAS: (number | undefined)[] = [undefined, 253, 200, 128, 65];

const m = new Movie(240, 120, 12, [0, 0, 0]);
const box = (x: number, y: number, w: number, h: number, fill = 1): Path => ({ fill, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
const squares = m.shape({ fills: COLOURS, lines: [], paths: COLOURS.map((_, i) => box(i * CELL * PX, 0, CELL * PX, CELL * PX, i + 1)) });
const ground = m.shape({ fills: [GROUND], lines: [], paths: [box(120 * PX, 0, 120 * PX, 120 * PX)] });
const row = m.sprite([{ id: squares, m: { tx: 0, ty: 0 } }]);
const places: Parameters<Movie['sprite']>[0] = [{ id: ground, m: { tx: 0, ty: 0 } }];
ALPHAS.forEach((alpha, j) => {
  for (const layer of [false, true]) {
    const ty = (j * 2 + (layer ? 1 : 0)) * CELL * PX;
    for (const tx of [0, 120 * PX]) places.push({ id: row, m: { tx, ty }, ...(alpha !== undefined ? { alpha } : {}), ...(layer ? { blend: 2 } : {}) });
  }
});
m.frame(m.sprite(places));

await Bun.write(out('lchart.swf'), m.bytes());
console.log('lchart.swf written');
