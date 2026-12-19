// Edges of shapes under an alpha colour transform. bun tools/charts/acharts2.ts -> achart2.swf
// (stage 320 x 200, ground 30,80,200). Cells 60 x 60 px at x = 10 + 70 c, y = 10 + 90 r.
//  r0 c0 opaque white triangle, cx alpha 205/256
//  r0 c1 opaque white triangle, cx alpha 128/256
//  r0 c2 one shape: two opaque fills (white, red) that share a slanted edge, cx alpha 205/256
//  r0 c3 one shape: white triangle with a red triangle inside it (fill on both sides of the edge), cx alpha 205/256
//  r1 c0 white alpha 205 triangle (fill alpha, no cx)
//  r1 c1 the r0 c2 shape with no cx (control)
//  r1 c2 rings: 6 nested squares rotated 20 degrees, white and blue alternating, cx alpha 205/256
//  r1 c3 the rings with no cx
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20;
const m = new Movie(320, 200, 12, [30, 80, 200]);
const at = (c: number, r: number): [number, number] => [(10 + 70 * c) * PX, (10 + 90 * r) * PX];
const tri = (fill: number, x: number, y: number): Path => ({ fill, line: 0, from: [x, y], pts: [[x + 60 * PX, y + 13 * PX], [x + 17 * PX, y + 60 * PX], [x, y]] });
const places: { id: number; m: { tx: number; ty: number }; cx?: number[] }[] = [];
const A205 = [256, 256, 256, 205, 0, 0, 0, 0], A128 = [256, 256, 256, 128, 0, 0, 0, 0];
const W = [255, 255, 255, 255], RED = [220, 30, 30, 255];
const put = (id: number, cx?: number[]) => places.push({ id, m: { tx: 0, ty: 0 }, cx });
put(m.shape({ fills: [W], lines: [], paths: [tri(1, ...at(0, 0))] }), A205);
put(m.shape({ fills: [W], lines: [], paths: [tri(1, ...at(1, 0))] }), A128);
const split = (x: number, y: number) => m.shape({ fills: [W, RED], lines: [], paths: [
  { fill: 1, line: 0, from: [x, y], pts: [[x + 60 * PX, y + 7 * PX], [x + 9 * PX, y + 60 * PX], [x, y]] },
  { fill: 2, line: 0, from: [x + 60 * PX, y + 7 * PX], pts: [[x + 60 * PX, y + 60 * PX], [x + 9 * PX, y + 60 * PX], [x + 60 * PX, y + 7 * PX]] },
] });
put(split(...at(2, 0)), A205);
{
  const [x, y] = at(3, 0);
  put(m.shape({ fills: [W, RED], lines: [], paths: [tri(1, x, y), { fill: 2, line: 0, from: [x + 10 * PX + 7, y + 8 * PX + 3], pts: [[x + 35 * PX + 11, y + 14 * PX + 5], [x + 17 * PX + 9, y + 37 * PX + 13], [x + 10 * PX + 7, y + 8 * PX + 3]] }] }), A205);
}
put(m.shape({ fills: [[255, 255, 255, 205]], lines: [], paths: [tri(1, ...at(0, 1))] }));
put(split(...at(1, 1)));
const rings = (cx0: number, cy0: number) => {
  const paths: Path[] = [];
  for (let k = 0; k < 6; k++) {
    const r = (28 - k * 4.3) * PX, a = (20 * Math.PI) / 180;
    const pt = (i: number) => { const t = a + (i * Math.PI) / 2; return [Math.round(cx0 + r * Math.cos(t)), Math.round(cy0 + r * Math.sin(t))]; };
    const p0 = pt(0);
    paths.push({ fill: 1 + (k & 1), line: 0, from: [p0[0]!, p0[1]!], pts: [pt(1), pt(2), pt(3), pt(0)] });
  }
  return m.shape({ fills: [W, [94, 145, 195, 255]], lines: [], paths });
};
{ const [x, y] = at(2, 1); put(rings(x + 30 * PX + 3, y + 30 * PX + 7), A205); }
{ const [x, y] = at(3, 1); put(rings(x + 30 * PX + 3, y + 30 * PX + 7)); }
m.frame(m.sprite(places));
await Bun.write(out('achart2.swf'), m.bytes());
console.log('achart2.swf');
