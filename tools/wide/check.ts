// Looks for the common bugs of a `wide` mod on every tick of a movie: art that ends inside the wider picture, sides that
// stay black, objects that come or go too early or too late, sides that stand still. Most of these are easy to miss on a
// contact sheet, because they last one or two ticks.
//
//   bun tools/wide/check.ts <movie> [--ticks 0..3158] [--mods wide] [--jobs 4] [--rules pop,empty] [--sheets] [--cached]
//
// It draws the movie with and without the mods in a headless Chrome (capture.ts), finds the places (rules.ts), and names
// the objects that came, went or changed there. `--sheets` writes a picture of each finding: a row with the movie and a
// row with the mods, for the ticks before, at and after it. `--cached` uses the frames of the last run again.
// The output is in out/wide/<movie>/: frames.rgb, findings.json, sheets/.
import { existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { MODS } from '../../mods/index';
import type { SwfDoc } from '../../src/format/doc';
import { bounds, mul } from '../../src/geom';
import { modPlayback, type Box } from '../../src/mod';
import { encodePng } from '../../src/node/png';
import type { Instance } from '../../src/play';
import { capture } from './capture';
import { Checker, PictureFinder, RULES, type Area, type Finding, type Pair, type Rule, type Size } from './rules';

const { values: o, positionals } = parseArgs({
  args: Bun.argv.slice(2), allowPositionals: true,
  options: {
    ticks: { type: 'string' }, mods: { type: 'string', default: 'wide' }, jobs: { type: 'string', default: '4' },
    rules: { type: 'string', default: Object.keys(RULES).join(',') }, movies: { type: 'string', default: 'site/public/movies' },
    sheets: { type: 'boolean', default: false }, cached: { type: 'boolean', default: false },
  },
});
const movie = positionals[0];
if (!movie || !MODS[movie]) {
  console.error(`usage: bun tools/wide/check.ts <movie> [--ticks a..b] [--mods wide] [--jobs 4] [--rules ${Object.keys(RULES).join(',')}] [--sheets] [--cached]\nmovies: ${Object.keys(MODS).join(', ')}`);
  process.exit(2);
}
const rules = o.rules.split(',') as Rule[];
for (const r of rules) if (!(r in RULES)) throw new Error(`no rule ${r}`);

const doc: SwfDoc = JSON.parse(readFileSync(path.join(o.movies, movie, 'movie.json'), 'utf8'));
const last = (doc.sound?.frames ?? doc.root.frames.length) - 1;
const range = /^(\d+)\.\.(\d+)$/.exec(o.ticks ?? `0..${last}`);
if (!range) throw new Error('--ticks: use a..b');
const from = Number(range[1]), to = Math.min(last, Number(range[2]));
const ids = o.mods.split(',');
const pb = modPlayback(doc, MODS[movie].filter((m) => ids.includes(m.id)));
const size: Size = { width: 320, height: Math.round((320 * pb.player.box.height) / pb.player.box.width) };

const out = path.join('out/wide', movie), file = path.join(out, 'frames.rgb'), info = path.join(out, 'frames.json');
const job = { movie, mods: o.mods, from, to, ...size };
mkdirSync(out, { recursive: true });
if (!o.cached || !existsSync(info)) {
  rmSync(info, { force: true });
  await capture(job, file, Number(o.jobs), (done, all) => process.stderr.write(`\r${done} / ${all} ticks`));
  process.stderr.write('\n');
  writeFileSync(info, JSON.stringify(job));
} else if (readFileSync(info, 'utf8') !== JSON.stringify(job)) throw new Error('--cached: the last run had other ticks or mods');

const fd = openSync(file, 'r'), bytes = size.width * size.height * 3;
function read(tick: number): Pair {
  const b = new Uint8Array(bytes * 2);
  readSync(fd, b, 0, b.length, (tick - from) * bytes * 2);
  return { plain: b.subarray(0, bytes), wide: b.subarray(bytes) };
}

// each box that the mod shows has its own sides
const views = new Map<string, { view: Box; finder: PictureFinder; ticks: number[] }>();
for (let t = from; t <= to; t++) {
  const view = pb.player.view(pb.offset + t), key = JSON.stringify(view);
  let v = views.get(key);
  if (!v) views.set(key, v = { view, finder: new PictureFinder(size), ticks: [] });
  v.ticks.push(t);
  v.finder.add(read(t));
}
interface Row extends Finding { objects: string[] }
const found: Row[] = [];
for (const { view, finder, ticks } of views.values()) {
  const picture = finder.picture(), c = new Checker(size, picture, [doc.background[0], doc.background[1], doc.background[2]]);
  console.log(`box ${view.x / 20},${view.y / 20} ${view.width / 20}x${view.height / 20} px, ${ticks.length} ticks from ${ticks[0]}: the picture is ${picture.x0}..${picture.x1} x ${picture.y0}..${picture.y1} of ${size.width}x${size.height}`);
  for (const t of ticks) c.add(t, read(t));
  for (const f of c.findings) if (rules.includes(f.rule)) found.push({ ...f, objects: objectsOf(f, view, picture) });
}
found.sort((a, b) => a.from - b.from);

/** The objects that came, went or changed their character at the tick of a pop, or those whose edge is at a seam. */
function objectsOf(f: Finding, view: Box, p: Area): string[] {
  const k = view.width / size.width;
  const px = (x0: number, y0: number, x1: number, y1: number) => ({ x0: view.x + x0 * k, y0: view.y + y0 * k, x1: view.x + x1 * k, y1: view.y + y1 * k });
  const area = { left: px(0, 0, p.x0, size.height), right: px(p.x1, 0, size.width, size.height), top: px(0, 0, size.width, p.y0), bottom: px(0, p.y1, size.width, size.height), picture: px(p.x0, p.y0, p.x1, p.y1) }[f.side];
  type Item = { char: number; box: { xmin: number; xmax: number; ymin: number; ymax: number } };
  const list = (tick: number) => {
    const all = new Map<string, Item>();
    const walk = (n: Instance, m: Instance['matrix'], at: string, level: number) => {
      for (const [d, c] of n.children) {
        const cm = mul(m, c.matrix), b = bounds(pb.player, c.char, c, cm, 20);
        if (!b || !c.visible) continue;
        all.set(`${at}${d}`, { char: c.char, box: b });
        if (level < 4) walk(c, cm, `${at}${d}/`, level + 1);
      }
    };
    walk(pb.player.at(pb.offset + tick), { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, '', 0);
    return all;
  };
  const meets = ({ box: b }: Item) => b.xmin < area.x1 && b.xmax > area.x0 && b.ymin < area.y1 && b.ymax > area.y0;
  const name = (at: string, i: Item) => `${at} (${i.char}) x ${Math.round(i.box.xmin / 20)}..${Math.round(i.box.xmax / 20)} y ${Math.round(i.box.ymin / 20)}..${Math.round(i.box.ymax / 20)}`;
  const now = list(f.at), rows: string[] = [];
  if (f.rule === 'pop' || f.rule === 'flash') {
    const old = list(Math.max(0, f.at - 1));
    for (const [at, i] of now) if (old.get(at)?.char !== i.char && meets(i)) rows.push(`+ ${name(at, i)}`);
    for (const [at, i] of old) if (now.get(at)?.char !== i.char && meets(i)) rows.push(`- ${name(at, i)}`);
  } else if (f.rule === 'seam') {
    const upright = f.side === 'left' || f.side === 'right', at0 = (upright ? view.x : view.y) + f.line! * k;
    for (const [at, i] of now) {
      const edges = upright ? [i.box.xmin, i.box.xmax] : [i.box.ymin, i.box.ymax];
      if (edges.some((e) => Math.abs(e - at0) <= 1.5 * k) && meets(i)) rows.push(name(at, i));
    }
  }
  return rows.slice(0, 8);
}

for (const f of found) {
  const ticks = f.from === f.to ? `${f.from}` : `${f.from}..${f.to} (worst ${f.at})`;
  console.log(`${f.rule.padEnd(7)} ${f.side.padEnd(7)} ${ticks.padEnd(26)} ${f.score.toFixed(2)}${f.line === undefined ? '' : ` at ${f.line}`}${f.objects.length ? `  ${f.objects.join('; ')}` : ''}`);
}
console.log(`${found.length} places to look at`);
writeFileSync(path.join(out, 'findings.json'), JSON.stringify(found, null, 1));

if (o.sheets) {
  const dir = path.join(out, 'sheets');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of found) {
    const ticks = [f.at - 1, f.at, f.at + 1].filter((t) => t >= from && t <= to), gap = 4;
    const width = (size.width + gap) * ticks.length, height = (size.height + gap) * 2, data = new Uint8Array(width * height * 4).fill(255);
    ticks.forEach((t, i) => {
      const pair = read(t);
      [pair.plain, pair.wide].forEach((px, j) => {
        for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) {
          const s = (y * size.width + x) * 3, d = ((y + j * (size.height + gap)) * width + x + i * (size.width + gap)) * 4;
          data[d] = px[s]!; data[d + 1] = px[s + 1]!; data[d + 2] = px[s + 2]!;
        }
      });
    });
    writeFileSync(path.join(dir, `${String(f.at).padStart(5, '0')}-${f.rule}-${f.side}.png`), encodePng({ width, height, data }));
  }
  console.log(`sheets: ${dir}`);
}
process.exit(0);
