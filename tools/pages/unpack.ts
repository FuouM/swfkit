// Unpacks the movie archives of `tools/pages/pack.ts` (one `<name>.zip` per movie) into a movies folder of the web
// player and writes its movie list `index.json`: the movies of `--titles` first, in that order and with those titles,
// then the others by folder name, each with its folder name as the title.
//
//   bun tools/pages/unpack.ts <movie zip>... [--to site/public/movies] [--titles tools/pages/titles.json]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { unzipSync } from 'fflate';
import type { SwfDoc } from '../../src/format/doc';
import { INDEX_FILE, movieEntry } from './movies';

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { to: { type: 'string', default: 'site/public/movies' }, titles: { type: 'string' } },
});
if (!positionals.length) {
  console.error('usage: bun tools/pages/unpack.ts <movie zip>... [--to site/public/movies] [--titles titles.json]');
  process.exit(2);
}

const to = path.resolve(values.to);
for (const zip of positionals) {
  const files = unzipSync(new Uint8Array(readFileSync(zip)));
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith('/')) continue;
    const p = path.resolve(to, name);
    if (!p.startsWith(to + path.sep)) throw new Error(`unpack: ${zip} has an entry outside the movies folder: ${name}`);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, data);
  }
}

// the movie list: every movie folder of `to`
const titles: Record<string, string> = values.titles ? JSON.parse(readFileSync(values.titles, 'utf8')) : {};
const order = Object.keys(titles);
const rank = (n: string) => (order.includes(n) ? order.indexOf(n) : order.length);
const names = readdirSync(to, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(to, d.name, 'movie.json')))
  .map((d) => d.name)
  .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
const entries = names.map((n) => {
  const doc: SwfDoc = JSON.parse(readFileSync(path.join(to, n, 'movie.json'), 'utf8'));
  return movieEntry(n, titles[n] ?? n, doc);
});
writeFileSync(path.join(to, INDEX_FILE), `${JSON.stringify(entries, null, 2)}\n`);
console.log(`${to}: ${entries.length} movies`);
