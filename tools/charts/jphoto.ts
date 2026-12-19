// A chart with one JPEG bitmap tag taken from a SWF, drawn 1:1, not smooth, at (16, 16) px.
// bun tools/charts/jphoto.ts <swf> <id> -> jphoto.swf (+ jphoto.jpg, the source of jphoto2.ts and jphoto3.ts)
import { readFileSync } from 'node:fs';
import { readSwf } from '../../src/format/file';
import { readJpeg } from '../../src/format/bitmap';
import { out } from './out';
import { Movie, type Path } from './swfw';
const f = readSwf(new Uint8Array(readFileSync(process.argv[2]!)));
const id = Number(process.argv[3]);
const t = f.tags.find((t) => [21, 35, 90].includes(t.code) && (t.body[0]! | (t.body[1]! << 8)) === id)!;
const b = readJpeg(t.body, t.code === 21 ? 2 : t.code === 35 ? 3 : 4);
const { width: W, height: H } = b;
const PX = 20;
await Bun.write(out('jphoto.jpg'), b.data);
const m = new Movie(W + 32, H + 32, 12, [0, 0, 0]);
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
const bid = m.jpeg(b.data);
const x = 16 * PX, y = 16 * PX;
m.frame(m.sprite([{ id: m.shape({ fills: [{ bitmap: bid, m: { sx: PX, sy: PX, tx: x, ty: y }, repeat: false, smooth: false }], lines: [], paths: [box(x, y, W * PX, H * PX)] }), m: { tx: 0, ty: 0 } }]));
await Bun.write(out('jphoto.swf'), m.bytes());
console.log(`jphoto.swf ${W}x${H}`);
