// The span runs of a frame (src/spans.ts) against the rule counted px by px: a px takes a new key from each layer
// that touches it, a px that a layer covers only in part has an edge, and a run of 16 px or more takes the float path
// in groups of 4 px.
import { expect, test } from 'bun:test';
import type { PathData } from '../src/format/doc';
import { scanFill } from '../src/scan';
import { sentRects, SpanRuns, type KeptRects } from '../src/spans';

/** The rule px by px, as the samples of each px count. */
function reference(w: number, h: number, ss: number, layers: [Float32Array, number, number, boolean][]): Uint8Array {
  const key = new Uint32Array(w * h), edge = new Uint8Array(w * h), cov = new Uint8Array(w * h);
  let n = 0;
  for (const [rects, tx, ty, opaque] of layers) {
    cov.fill(0);
    for (let i = 0; i < rects.length; i += 4) {
      const x0 = Math.max(0, rects[i]! + tx), y0 = Math.max(0, rects[i + 1]! + ty);
      const x1 = Math.min(w * ss, rects[i + 2]! + tx), y1 = Math.min(h * ss, rects[i + 3]! + ty);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cov[Math.floor(y / ss) * w + Math.floor(x / ss)]!++;
    }
    const id = Math.imul(++n, 0x9e3779b1) >>> 0;
    for (let j = 0; j < w * h; j++) {
      if (!cov[j]) continue;
      if (cov[j] === ss * ss && opaque) { key[j] = id; edge[j] = 0; } else {
        key[j] = (Math.imul(key[j]!, 31) + id) >>> 0;
        if (cov[j]! < ss * ss) edge[j] = 1;
      }
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let s = 0; s < w;) {
      let e = s + 1;
      while (e < w && !edge[row + e - 1] && !edge[row + e] && key[row + e - 1] === key[row + e]) e++;
      if (e - s >= 16) out.fill(255, row + s, row + s + (e - s) - ((e - s) % 4));
      s = e;
    }
  }
  return out;
}

/** A seeded random number in 0..1. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

test('the runs of random layers match the rule px by px', () => {
  const w = 97, h = 41, ss = 4, r = rng(7);
  const sent = sentRects(), kept: KeptRects = new Map();
  for (let round = 0; round < 40; round++) {
    const layers: [Float32Array, number, number, boolean][] = [];
    for (let l = 0; l < 30; l++) {
      // a polygon of 3 to 8 points; some layers are large rectangles that cover whole px
      const p: PathData = [];
      if (r() < 0.3) {
        const x0 = Math.floor(r() * w) * ss, y0 = Math.floor(r() * h) * ss;
        const x1 = x0 + Math.floor(r() * w) * ss + ss, y1 = y0 + Math.floor(r() * h) * ss + ss;
        p.push(0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 1, x0, y0);
      } else {
        const k = 3 + Math.floor(r() * 6);
        for (let i = 0; i < k; i++) p.push(i ? 1 : 0, Math.floor((r() * 1.4 - 0.2) * w * ss), Math.floor((r() * 1.4 - 0.2) * h * ss));
        p.push(1, p[1]!, p[2]!);
      }
      const rects = scanFill(p, undefined, 0, 1, 0, 0, 1, true, 0).rects;
      layers.push([rects, Math.floor(r() * 9) - 4, Math.floor(r() * 9) - 4, r() < 0.6]);
    }
    const all = new SpanRuns(w, h, ss), band = new SpanRuns(w, h, ss);
    all.need(0, h * ss);
    // a band of rows (sample rows, not on px bounds): its px rows match, the other rows are never read
    const b0 = Math.floor(r() * h * ss), b1 = b0 + 1 + Math.floor(r() * 40);
    band.need(b0, b1);
    for (const [rects, tx, ty, opaque] of layers) { all.layer(rects, tx, ty, opaque); band.layer(rects, tx, ty, opaque); }
    const ref = reference(w, h, ss, layers);
    // as a worker finds them: the layers and rows packed, then unpacked
    expect(SpanRuns.unpack(all.pack(sent), kept).float()).toEqual(ref);
    // the worker has the rectangles now: they do not go again
    const again = all.pack(sent);
    expect(again.rects.length).toBe(0);
    expect(SpanRuns.unpack(again, kept).float()).toEqual(ref);
    expect(all.float()).toEqual(ref);
    const y0 = Math.floor(b0 / ss), y1 = Math.min(h, Math.ceil(b1 / ss));
    expect(band.float().subarray(y0 * w, y1 * w)).toEqual(ref.subarray(y0 * w, y1 * w));
  }
});
