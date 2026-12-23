// The scanner of wasm/scan.ts for scan.ts: loads the module, passes the numbers and reads the result. Each function
// gives null when there is no WebAssembly SIMD, when a Content-Security-Policy forbids it (it needs
// `wasm-unsafe-eval`) or after the module ran out of memory. The caller then scans in JavaScript, with the same result.
import type { PathData } from './format/doc';
import type { ScanFill } from './scan';
import { SCAN_WASM } from './scanwasm';

interface Kernel {
  memory: WebAssembly.Memory;
  reserve(n: number): number;
  scan(n: number, morph: number, ratio: number, a: number, b: number, c: number, d: number, wide: number, odd: number, lo: number, hi: number): number;
  scanEdges(n: number, nonzero: number, wide: number, odd: number, lo: number, hi: number): number;
  rects(): number;
  box: WebAssembly.Global;
  wasCut(): number;
}

/** The module; undefined before the first scan, null when it does not run here. */
let kernel: Kernel | null | undefined;
let on = true;
/** Views of its memory, made again after it grew. */
let f64 = new Float64Array(0), f32 = new Float32Array(0), i32 = new Int32Array(0);

/** `false`: scans run in JavaScript, in this thread (to compare the two). */
export function useScanKernel(use: boolean) {
  on = use;
}

/** True when scans run in WebAssembly in this thread. */
export function hasScanKernel(): boolean {
  return on && load() !== null;
}

function load(): Kernel | null {
  if (kernel !== undefined) return kernel;
  try {
    // a few kB: a browser compiles it at once on the main thread too
    const module = new WebAssembly.Module(Uint8Array.from(atob(SCAN_WASM), (c) => c.charCodeAt(0)));
    kernel = new WebAssembly.Instance(module).exports as unknown as Kernel;
  } catch {
    kernel = null;
  }
  return kernel;
}

function views(k: Kernel) {
  const b = k.memory.buffer;
  if (f64.buffer === b) return;
  f64 = new Float64Array(b);
  f32 = new Float32Array(b);
  i32 = new Int32Array(b);
}

/** The result of a scan that gave `n` numbers. */
function result(k: Kernel, n: number, lo: number, hi: number): ScanFill {
  views(k);
  const r = k.rects() >>> 2, b = (k.box.value as number) >>> 2, cut = k.wasCut();
  return {
    rects: f32.slice(r, r + n),
    box: n ? [i32[b]!, i32[b + 1]!, i32[b + 2]!, i32[b + 3]!] : [Infinity, Infinity, -Infinity, -Infinity],
    lo: cut ? lo : -Infinity,
    hi: cut ? hi : Infinity,
  };
}

/** After a trap (no more memory) the state of the module is unknown: JavaScript from here on. */
function failed(e: unknown): null {
  if (!(e instanceof WebAssembly.RuntimeError)) throw e;
  kernel = null;
  f64 = new Float64Array(0); f32 = new Float32Array(0); i32 = new Int32Array(0);
  return null;
}

/** `scanFill` (scan.ts) in WebAssembly, or null. */
export function kernelFill(path: PathData, end: PathData | undefined, ratio: number, a: number, b: number, c: number, d: number, wide: boolean, odd: number, lo: number, hi: number): ScanFill | null {
  const k = on ? load() : null;
  if (!k) return null;
  const n = path.length, e = end && ratio ? end : undefined;
  try {
    const at = k.reserve(e ? n * 2 : n) >>> 3;
    views(k);
    for (let i = 0; i < n; i++) f64[at + i] = path[i]!;
    if (e) for (let i = 0; i < n; i++) f64[at + n + i] = e[i]!;
    return result(k, k.scan(n, e ? 1 : 0, Math.round(ratio * 65535), a, b, c, d, +wide, odd, lo, hi), lo, hi);
  } catch (err) {
    return failed(err);
  }
}

/** `EdgeScan.fill` (scan.ts) in WebAssembly, or null: the first `n` numbers of `ops`. */
export function kernelEdges(ops: Float64Array, n: number, nonzero: boolean, wide: boolean, odd: number, lo: number, hi: number): ScanFill | null {
  const k = on ? load() : null;
  if (!k) return null;
  try {
    const at = k.reserve(n) >>> 3;
    views(k);
    f64.set(ops.subarray(0, n), at);
    return result(k, k.scanEdges(n, +nonzero, +wide, odd, lo, hi), lo, hi);
  } catch (err) {
    return failed(err);
  }
}
