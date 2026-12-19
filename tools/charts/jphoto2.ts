// The photo JPEG of jphoto.ts in 4 smooth fills (no repeat), each in a box of 180 x 180 px:
// a: scale 0.2766 not turned (level 1); b: the cirnoeng matrix (turned 10.5 degrees, level 1);
// c: turned 10.5 degrees at scale 0.553 (level 0); d: scale 0.553 not turned.
// Run jphoto.ts first. bun tools/charts/jphoto2.ts -> jphoto2.swf
import { readFileSync } from 'node:fs';
import { out } from './out';
import { Movie, type Mat, type Path } from './swfw';
const data = new Uint8Array(readFileSync(out('jphoto.jpg')));
const PX = 20, S = 200;
const m = new Movie(2 * S + 16, 2 * S + 16, 12, [0, 0, 0]);
const bid = m.jpeg(data);
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
// cirnoeng fill: a 5.4388427734375 b -1.01348876953125 c 1.01348876953125 d 5.4388427734375 (twips a texel)
const a0 = 5.4388427734375, b0 = -1.01348876953125;
const cells: { m: Mat; x: number; y: number }[] = [
  { x: 8, y: 8, m: { sx: Math.hypot(a0, b0), sy: Math.hypot(a0, b0), tx: 0, ty: 0 } },
  { x: 8 + S, y: 8, m: { sx: a0, sy: a0, r0: b0, r1: -b0, tx: 0, ty: 0 } },
  { x: 8, y: 8 + S, m: { sx: 2 * a0, sy: 2 * a0, r0: 2 * b0, r1: -2 * b0, tx: 0, ty: 0 } },
  { x: 8 + S, y: 8 + S, m: { sx: 2 * Math.hypot(a0, b0), sy: 2 * Math.hypot(a0, b0), tx: 0, ty: 0 } },
];
const ids: number[] = [];
for (const c of cells) {
  // the fill origin 7.3 px into the box (a part of a px as in a movie), the box 180 x 180 px
  const tx = Math.round((c.x + 7.3) * PX), ty = Math.round((c.y - 30.45) * PX);
  ids.push(m.shape({ fills: [{ bitmap: bid, m: { ...c.m, tx, ty }, repeat: false, smooth: true }], lines: [], paths: [box(c.x * PX, c.y * PX, 180 * PX, 180 * PX)] }));
}
m.frame(m.sprite(ids.map((id) => ({ id, m: { tx: 0, ty: 0 } }))));
await Bun.write(out('jphoto2.swf'), m.bytes());
console.log('jphoto2.swf');
