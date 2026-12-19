// Edges of fills with alpha. bun tools/charts/acharts.ts -> achart.swf (stage 320 x 200, ground 30,80,200).
// Cells (each 60 x 60 px, at x = 10 + 70 c, y = 10 + 90 r):
//  r0 c0 white alpha 128 triangle (slanted edges)
//  r0 c1 black alpha 41 triangle
//  r0 c2 one shape: two fills with alpha 128 (white, red) that share a slanted edge
//  r0 c3 two shapes, white alpha 128 then red alpha 128, the second's edge on the first's edge
//  r1 c0 white alpha 128 disc (curves)
//  r1 c1 opaque white triangle (control)
//  r1 c2 white alpha 200 triangle over an opaque red triangle with the same edge
//  r1 c3 a triangle with alpha 128 white and an opaque black line (1 px) on its slanted edge
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20;
const m = new Movie(320, 200, 12, [30, 80, 200]);
const at = (c: number, r: number): [number, number] => [(10 + 70 * c) * PX, (10 + 90 * r) * PX];
const tri = (fill: number, x: number, y: number, line = 0): Path => ({ fill, line, from: [x, y], pts: [[x + 60 * PX, y + 13 * PX], [x + 17 * PX, y + 60 * PX], [x, y]] });
const places: { id: number; m: { tx: number; ty: number } }[] = [];
const put = (id: number) => places.push({ id, m: { tx: 0, ty: 0 } });
const W128 = [255, 255, 255, 128], R128 = [255, 0, 0, 128];
put(m.shape({ fills: [W128], lines: [], paths: [tri(1, ...at(0, 0))] }));
put(m.shape({ fills: [[0, 0, 0, 41]], lines: [], paths: [tri(1, ...at(1, 0))] }));
{
  const [x, y] = at(2, 0);
  // two triangles of the square, fill 1 left of the diagonal (fill0) and fill 2 right of it (fill1 on the shared edge)
  const a: Path = { fill: 1, line: 0, from: [x, y], pts: [[x + 60 * PX, y + 7 * PX], [x + 9 * PX, y + 60 * PX], [x, y]] };
  const b: Path = { fill: 2, line: 0, from: [x + 60 * PX, y + 7 * PX], pts: [[x + 60 * PX, y + 60 * PX], [x + 9 * PX, y + 60 * PX], [x + 60 * PX, y + 7 * PX]] };
  put(m.shape({ fills: [W128, R128], lines: [], paths: [a, b] }));
}
{
  const [x, y] = at(3, 0);
  put(m.shape({ fills: [W128], lines: [], paths: [{ fill: 1, line: 0, from: [x, y], pts: [[x + 60 * PX, y + 7 * PX], [x + 9 * PX, y + 60 * PX], [x, y]] }] }));
  put(m.shape({ fills: [R128], lines: [], paths: [{ fill: 1, line: 0, from: [x + 60 * PX, y + 7 * PX], pts: [[x + 60 * PX, y + 60 * PX], [x + 9 * PX, y + 60 * PX], [x + 60 * PX, y + 7 * PX]] }] }));
}
{
  const [x, y] = at(0, 1), cx = x + 30 * PX, cy = y + 30 * PX, r = 27 * PX + 7;
  const pts: number[][] = [];
  for (let k = 1; k <= 8; k++) {
    const a0 = ((k - 0.5) * Math.PI) / 4, a1 = (k * Math.PI) / 4, rc = r / Math.cos(Math.PI / 8);
    pts.push([Math.round(cx + rc * Math.cos(a0)), Math.round(cy + rc * Math.sin(a0)), Math.round(cx + r * Math.cos(a1)), Math.round(cy + r * Math.sin(a1))]);
  }
  put(m.shape({ fills: [W128], lines: [], paths: [{ fill: 1, line: 0, from: [cx + r, cy], pts }] }));
}
put(m.shape({ fills: [[255, 255, 255, 255]], lines: [], paths: [tri(1, ...at(1, 1))] }));
put(m.shape({ fills: [[255, 0, 0, 255]], lines: [], paths: [tri(1, ...at(2, 1))] }));
put(m.shape({ fills: [[255, 255, 255, 200]], lines: [], paths: [tri(1, ...at(2, 1))] }));
put(m.shape({ fills: [W128], lines: [{ width: PX, color: [0, 0, 0, 255] }], paths: [tri(1, ...at(3, 1), 1)] }));
m.frame(m.sprite(places));
await Bun.write(out('achart.swf'), m.bytes());
console.log('achart.swf');
