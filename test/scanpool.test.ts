// The queue of ScanPool, with a worker that answers when the test says so.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { PathData } from '../src/format/doc';
import { ScanPool, type ScanJob, type ToWorker } from '../src/scanpool';

class FakeWorker {
  static all: FakeWorker[] = [];
  got: ToWorker[] = [];
  private on: (e: { data: unknown }) => void = () => {};
  constructor() { FakeWorker.all.push(this); }
  addEventListener(_: string, f: (e: { data: unknown }) => void) { this.on = f; }
  postMessage(m: ToWorker) { this.got.push(m); }
  terminate() {}
  /** Answers message `m`. */
  answer(m: ToWorker) { this.on({ data: { fills: m.jobs.map((j) => [j.key, { rects: new Float32Array(4), box: [0, 0, 1, 1], lo: j.lo, hi: j.hi }]) } }); }
}
const real = globalThis.Worker;
beforeAll(() => { globalThis.Worker = FakeWorker as unknown as typeof Worker; });
afterAll(() => { globalThis.Worker = real; });

const path: PathData = new Array<number>(1000).fill(0);
const job = (k: number): { job: ScanJob; get: () => [PathData] } => ({
  job: { kind: 'fill', key: `k${k}`, path: `p${k}`, r: 0, lo: 0, hi: 10, a: 1, b: 0, c: 0, d: 1, wide: true, odd: 0 }, get: () => [path],
});

test('small scans go in few messages, each result comes back once, and a dropped scan never goes', () => {
  FakeWorker.all = [];
  const pool = new ScanPool(1), doc = {}, done: string[] = [], n = 400;
  pool.run(doc, Array.from({ length: n }, (_, k) => job(k)), (k) => done.push(k));
  const w = FakeWorker.all[0]!;
  const sent = w.got.reduce((s, m) => s + m.jobs.length, 0);
  expect(sent).toBeGreaterThan(8 * w.got.length - 1);
  expect(sent).toBeLessThan(n);
  // the last scan still waits: a frame that found all its rows leaves it out, one that found fewer does not
  pool.drop(doc, `k${n - 1}`, 0, 10);
  pool.drop(doc, `k${n - 2}`, 0, 5);
  expect(pool.pending(doc, `k${n - 1}`)).toBe(false);
  expect(pool.pending(doc, `k${n - 2}`)).toBe(true);
  for (let i = 0; i < w.got.length; i++) w.answer(w.got[i]!);
  expect(done).toEqual(Array.from({ length: n - 1 }, (_, k) => `k${k}`));
  expect(pool.pending(doc, 'k0')).toBe(false);
});
