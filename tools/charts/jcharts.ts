// A test chart for the JPEG decoder of Flash Player. bun tools/charts/jcharts.ts (needs ffmpeg on the PATH)
// Writes jchart.swf and jchart-<n>.jpg: one frame, 3 rows, each a 128 x 64 px JPEG
// (DefineBitsJPEG2) drawn 1:1, not smooth, at x = 16 px, y = 16 + 80 k px. Rows: 4:2:0, 4:2:2, 4:4:4 chroma.
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20, W = 128, H = 64;
// the source: colour ramps, a hash noise, hard edges and a few thin lines
const ppm = new Uint8Array(W * H * 3);
let s = 12345;
const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) >>> 16) & 255;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = (y * W + x) * 3;
  let c = [x * 2, y * 4, 255 - x * 2];
  if (x >= 64 && y < 32) c = [rnd(), rnd(), rnd()];
  if (x >= 64 && y >= 32) c = ((x >> 3) + (y >> 3)) % 2 ? [230, 30, 40] : [20, 200, 60];
  if (x === 20 || y === 50) c = [255, 255, 255];
  ppm.set(c, i);
}
const head = new TextEncoder().encode(`P6\n${W} ${H}\n255\n`);
await Bun.write(out('jchart-src.ppm'), new Uint8Array([...head, ...ppm]));
const fmts = ['yuvj420p', 'yuvj422p', 'yuvj444p'];
const m = new Movie(160, 16 + 80 * fmts.length, 12, [0, 0, 0]);
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
const paths: number[] = [];
for (const [k, f] of fmts.entries()) {
  const p = Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-i', out('jchart-src.ppm'), '-pix_fmt', f, '-q:v', '3', out(`jchart-${k}.jpg`)]);
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  const id = m.jpeg(new Uint8Array(await Bun.file(out(`jchart-${k}.jpg`)).arrayBuffer()));
  const x = 16 * PX, y = (16 + 80 * k) * PX;
  paths.push(m.shape({ fills: [{ bitmap: id, m: { sx: PX, sy: PX, tx: x, ty: y }, repeat: false, smooth: false }], lines: [], paths: [box(x, y, W * PX, H * PX)] }));
}
m.frame(m.sprite(paths.map((id) => ({ id, m: { tx: 0, ty: 0 } }))));
await Bun.write(out('jchart.swf'), m.bytes());
console.log(`jchart.swf: ${fmts.length} rows`);
