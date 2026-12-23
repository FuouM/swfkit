// The scanner in WebAssembly (wasm/scan.ts) gives the bits of the one in TypeScript (src/scan.ts): random fills, morphs
// and outlines, at the sizes of real shapes and far outside them.
import { afterAll, expect, test } from 'bun:test';
import { circle, star } from '../bench/movie';
import type { PathData } from '../src/format/doc';
import { EdgeScan, scanFill, scanFillJs, type ScanFill } from '../src/scan';
import { hasScanKernel, useScanKernel } from '../src/scankernel';

afterAll(() => useScanKernel(true));

let seed = 1;
/** A random number from 0 to 1 (mulberry32), the same on each run. */
function rnd(): number {
  let t = (seed = (seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (n: number) => Math.floor(rnd() * n);
const at = (r: number) => Math.round((rnd() * 2 - 1) * r);

/** Closed sub-paths of lines and curves with points up to `r` from the middle. */
function randomPath(r: number, frac: boolean): PathData {
  const p: PathData = [], v = () => (frac ? (rnd() * 2 - 1) * r : at(r));
  for (let s = 1 + int(3); s > 0; s--) {
    const x = v(), y = v();
    p.push(0, x, y);
    for (let k = 1 + int(12); k > 0; k--) {
      if (rnd() < 0.5) p.push(1, v(), rnd() < 0.1 ? p[p.length - 1]! : v());
      else p.push(2, v(), v(), v(), v());
    }
    p.push(1, x, y);
  }
  return p;
}

/** A morph end for `p`: the same ops, some curves with their control in the middle (`midControl`). */
function randomEnd(p: PathData, r: number): PathData {
  const e: PathData = [];
  for (let k = 0; k < p.length;) {
    const n = p[k] === 2 ? 5 : 3;
    e.push(p[k]!);
    const x0 = e[e.length - 3]!, y0 = e[e.length - 2]!;
    for (let i = 1; i < n; i++) e.push(at(r));
    if (n === 5 && rnd() < 0.5) {
      const l = e.length;
      e[l - 4] = (x0 + e[l - 2]!) / 2;
      e[l - 3] = (y0 + e[l - 1]!) / 2;
    }
    k += n;
  }
  return e;
}

/** The bits of a result (a -0 or a NaN shows too). */
const bits = (s: ScanFill) => ({ rects: Buffer.from(s.rects.buffer, s.rects.byteOffset, s.rects.byteLength).toString('hex'), box: s.box, lo: s.lo, hi: s.hi });

test('the module runs here', () => {
  expect(hasScanKernel()).toBe(true);
});

test('random fills and morphs: the bits of the TypeScript scanner', () => {
  let covered = 0;
  for (let i = 0; i < 3000; i++) {
    const r = [30, 400, 4000, 60000][int(4)]!, p = randomPath(r, rnd() < 0.2);
    const end = rnd() < 0.3 ? randomEnd(p, r) : undefined, s = 0.02 + rnd() * 0.4, a = rnd() * 7;
    const m = [Math.cos(a) * s, Math.sin(a) * s, -Math.sin(a) * s, Math.cos(a) * s] as const;
    const lo = rnd() < 0.5 ? -Infinity : at(r * s), hi = rnd() < 0.5 ? Infinity : at(r * s) + int(200);
    const args = [p, end, rnd() < 0.1 ? 0 : rnd(), ...m, rnd() < 0.5, int(2), lo, hi] as const;
    const js = scanFillJs(...args);
    expect(bits(scanFill(...args))).toEqual(bits(js));
    covered += js.rects.length;
  }
  expect(covered).toBeGreaterThan(100000);
});

test('shapes with many edges, an empty path and a path far away', () => {
  for (const p of [star(4000, 9000, 0.4), circle(20000), [], [0, 5, 5], [0, 0, 0, 1, 0, 0]] as PathData[]) {
    expect(bits(scanFill(p, undefined, 0, 0.2, 0, 0, 0.2, true, 1))).toEqual(bits(scanFillJs(p, undefined, 0, 0.2, 0, 0, 0.2, true, 1)));
  }
  // past the 2^23 samples where a column still fits, and past float32
  for (const x of [8388000, 8388608, 16777217, 3e8, 3e9]) {
    const p: PathData = [0, x, 0, 1, x + 501, 40, 2, x + 90, 90, x + 7, 300, 1, x, 0];
    expect(bits(scanFill(p, undefined, 0, 1, 0, 0, 1, true, 0))).toEqual(bits(scanFillJs(p, undefined, 0, 1, 0, 0, 1, true, 0)));
  }
});

test('outlines by both winding rules: the bits of the TypeScript scanner', () => {
  for (let i = 0; i < 1500; i++) {
    const s = new EdgeScan(rnd() < 0.5, int(2)), r = [20, 300, 3000][int(3)]!;
    s.clear(rnd() < 0.5 ? -Infinity : at(r), rnd() < 0.5 ? Infinity : at(r) + int(200));
    const x0 = at(r), y0 = at(r);
    let x = x0, y = y0;
    for (let k = int(150); k >= 0; k--) {
      const nx = k ? at(r) : x0, ny = k ? at(r) : y0;
      if (rnd() < 0.5) s.line(x, y, nx, ny);
      else s.curve(x, y, at(r), at(r), nx, ny);
      x = nx; y = ny;
    }
    const nonzero = rnd() < 0.7;
    expect(bits(s.fill(nonzero))).toEqual(bits(s.fillJs(nonzero)));
  }
  // no scan of this file made the module give up
  expect(hasScanKernel()).toBe(true);
});

test('without WebAssembly the scans run in TypeScript', () => {
  useScanKernel(false);
  expect(hasScanKernel()).toBe(false);
  const p = circle(3000);
  expect(bits(scanFill(p, undefined, 0, 0.2, 0, 0, 0.2, true, 0))).toEqual(bits(scanFillJs(p, undefined, 0, 0.2, 0, 0, 0.2, true, 0)));
  useScanKernel(true);
});
