// One shape of a movie alone: by default the banner shape 263 of iosys_cirnoeng.
// bun tools/charts/bancharts.ts <swf> [shape id] -> banchart.swf (480 x 160, ground 30,80,200).
// Row 0 (y = 40 px): the shape at tx 8276 twips under cx alpha 205/256. Row 1 (y = 120 px): the same, opaque.
import { readFileSync } from 'node:fs';
import { readMovie } from '../../src/format/movie';
import { out } from './out';
import { Movie, type Path } from './swfw';

const movie = readMovie(new Uint8Array(readFileSync(process.argv[2]!)));
const ch = movie.characters.get(Number(process.argv[3] ?? 263));
if (ch?.kind !== 'shape') throw new Error('the character is not a shape');
const paths: Path[] = [];
for (const d of ch.paths) {
  const p = d.path;
  let cur: Path | null = null;
  for (let k = 0; k < p.length;) {
    if (p[k] === 0) { cur = { fill: d.style + 1, line: 0, from: [p[k + 1]!, p[k + 2]!], pts: [] }; paths.push(cur); k += 3; }
    else if (p[k] === 1) { cur!.pts.push([p[k + 1]!, p[k + 2]!]); k += 3; }
    else { cur!.pts.push([p[k + 1]!, p[k + 2]!, p[k + 3]!, p[k + 4]!]); k += 5; }
  }
}
const fills = ch.fills.map((f) => {
  if (f.type !== 'solid') throw new Error(`fill ${f.type}: only solid fills`);
  return f.color;
});
const m = new Movie(480, 160, 12, [30, 80, 200]);
const id = m.shape({ fills, lines: [], paths });
m.frame(m.sprite([
  { id, m: { tx: 8276, ty: 800 }, cx: [256, 256, 256, 205, 0, 0, 0, 0] },
  { id, m: { tx: 8276, ty: 2400 } },
]));
await Bun.write(out('banchart.swf'), m.bytes());
console.log('banchart.swf', paths.length);
