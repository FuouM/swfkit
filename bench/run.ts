// `bun run bench`: runs the benches that need no browser (needs 'none'). Each bench: 5 warm-up runs, then 30 timed
// runs of wall time. Prints the time of each run and the median, and adds one JSON line per bench to
// bench/results.jsonl. A browser host (for example the pve CLI) runs the WebGL and Canvas2D benches.
import { appendFileSync } from 'node:fs';
import { arch, cpus, platform, release } from 'node:os';
import path from 'node:path';
import { bench as draw } from './draw';
import { bench as gpu } from './gpu';
import { bench as library } from './library';
import { bench as saffron } from './saffron';
import { bench as scan } from './scan';
import type { Bench, BenchNeed } from './types';

const WARMUP = 5;
const RUNS = 30;
const RESULTS = path.join(import.meta.dir, 'results.jsonl');

/** One line of bench/results.jsonl. Times in milliseconds. */
interface BenchRecord {
  ts: string;
  id: string;
  /** `wall`: performance.now() around each run. */
  method: 'wall';
  n: number;
  medianMs: number;
  p90Ms: number;
  machine: { os: string; cpu: string; bun: string };
}

async function measure<S>(b: Bench<'none', S>): Promise<number[]> {
  const s = await b.setup({});
  for (let i = 0; i < WARMUP; i++) b.run(s);
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    b.run(s);
    times.push(performance.now() - t0);
  }
  b.dispose(s);
  return times;
}

/** The benches that need no browser. */
const CPU = [{ id: saffron.id, times: () => measure(saffron) }, { id: scan.id, times: () => measure(scan) }];
const browser: { id: string; needs: BenchNeed }[] = [draw, gpu, library];
const machine = { os: `${platform()} ${release()} ${arch()}`, cpu: cpus()[0]?.model.trim() ?? 'unknown', bun: Bun.version };
const ts = new Date().toISOString();
const lines: string[] = [];
for (const b of CPU) {
  const times = await b.times();
  console.log(`${b.id}: ${times.map((t) => t.toFixed(3)).join(' ')}`);
  const sorted = [...times].sort((x, y) => x - y);
  const rec: BenchRecord = {
    ts, id: b.id, method: 'wall', n: times.length, medianMs: sorted[Math.floor(RUNS / 2)]!, p90Ms: sorted[Math.floor(RUNS * 0.9)]!, machine,
  };
  console.log(`${b.id}: median ${rec.medianMs.toFixed(3)} ms, p90 ${rec.p90Ms.toFixed(3)} ms (${RUNS} runs)`);
  lines.push(JSON.stringify(rec));
}
for (const b of browser) console.log(`${b.id}: skipped (needs ${b.needs}: run it in a browser host)`);
appendFileSync(RESULTS, lines.join('\n') + '\n');
