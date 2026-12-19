// The photo JPEG of jphoto.ts at scale 1/2, 1/4 and 1/8, not smooth, on whole px: Flash shows the texels of its
// half-size bitmaps 1:1. Places: (8, 8), (316, 8), (316, 166).
// Run jphoto.ts first. bun tools/charts/jphoto3.ts -> jphoto3.swf
import { readFileSync } from 'node:fs';
import { out } from './out';
import { Movie, type Path } from './swfw';
const data = new Uint8Array(readFileSync(out('jphoto.jpg')));
const PX = 20, N = 600;
const m = new Movie(480, 320, 12, [0, 0, 0]);
const bid = m.jpeg(data);
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
const ids: number[] = [];
for (const [k, x, y] of [[2, 8, 8], [4, 316, 8], [8, 316, 166]] as const) {
  const s = N / k;
  ids.push(m.shape({ fills: [{ bitmap: bid, m: { sx: PX / k, sy: PX / k, tx: x * PX, ty: y * PX }, repeat: false, smooth: false }], lines: [], paths: [box(x * PX, y * PX, s * PX, s * PX)] }));
}
m.frame(m.sprite(ids.map((id) => ({ id, m: { tx: 0, ty: 0 } }))));
await Bun.write(out('jphoto3.swf'), m.bytes());
console.log('jphoto3.swf');
