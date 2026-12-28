// Packs converted movie folders (the folders that `importSwf` writes) for the web player: one zip archive per movie,
// `<name>.zip`, with the folder `<name>/` and only the files that the player loads. The archives go to the GitHub
// release `movies`. The Pages workflow unpacks them with `tools/pages/unpack.ts`, which also writes the movie list.
//
//   bun tools/pages/pack.ts <movie folder>... [--out out/movies]
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { zipSync, type Zippable } from 'fflate';
import { SOUND_FILE, type SwfDoc } from '../../src/format/doc';

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { out: { type: 'string', default: 'out/movies' } },
});
if (!positionals.length) {
  console.error('usage: bun tools/pages/pack.ts <movie folder>... [--out out/movies]');
  process.exit(2);
}

const out = path.resolve(values.out);
mkdirSync(out, { recursive: true });

/** Adds the file `p` (or the files below the folder `p`) to `into` as the zip entry `name` (or the entries below it).
 *  JSON compresses well; the pictures and the sound are packed already, so they are stored. */
function add(p: string, name: string, into: Zippable) {
  if (!statSync(p).isDirectory()) {
    into[name] = [new Uint8Array(readFileSync(p)), { level: name.endsWith('.json') ? 9 : 0 }];
    return;
  }
  for (const f of readdirSync(p)) add(path.join(p, f), `${name}/${f}`, into);
}

const names = new Set<string>();
const written: string[] = [];
for (const folder of positionals) {
  const dir = path.resolve(folder);
  const name = path.basename(dir);
  const file = path.join(dir, 'movie.json');
  if (!existsSync(file)) throw new Error(`pack: ${dir} has no movie.json (not a converted movie folder)`);
  if (names.has(name)) throw new Error(`pack: two movie folders are named ${name}`);
  names.add(name);
  const doc: SwfDoc = JSON.parse(readFileSync(file, 'utf8'));
  const files: Zippable = {};
  for (const f of ['movie.json', 'bitmaps', 'video', 'sounds', ...(doc.sound ? [SOUND_FILE] : [])]) {
    const p = path.join(dir, f);
    if (existsSync(p)) add(p, `${name}/${f}`, files);
  }
  const zip = path.join(out, `${name}.zip`);
  writeFileSync(zip, zipSync(files));
  written.push(zip);
  console.log(`${zip}: ${(statSync(zip).size / 2 ** 20).toFixed(1)} MiB`);
}

console.log(`Upload: gh release upload movies ${written.map((z) => `"${z}"`).join(' ')} --clobber`);
console.log('(first time: gh release create movies --title movies --notes "Movies of the web player")');
