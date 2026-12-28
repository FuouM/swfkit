// The worker of ScanPool (scanpool.ts): keeps the paths it gets, scans fills (scan.ts) and lines (stroker.ts), finds
// the span runs of a frame (spans.ts), and sends the results of each message back at once, their arrays moved, not
// copied.
import type { PathData } from './format/doc';
import { scanFill, type ScanFill } from './scan';
import type { FromWorker, ToWorker } from './scanpool';
import { SpanRuns, type KeptRects } from './spans';
import { Stroker } from './stroker';

const paths = new Map<string, [PathData, PathData | undefined]>();
/** The rectangles of the span run jobs. */
const kept: KeptRects = new Map();
/** A stroker for each SWF version. */
const strokers = new Map<number, Stroker>();

addEventListener('message', (e: MessageEvent<ToWorker>) => {
  const { forget, jobs, runs } = e.data;
  if (runs) {
    const float = SpanRuns.unpack(runs.pack, kept).float();
    postMessage({ key: runs.key, float } satisfies FromWorker, { transfer: [float.buffer] });
  }
  if (forget) for (const k of [...paths.keys()]) if (k.startsWith(forget)) paths.delete(k);
  for (const [name, p, end] of e.data.paths) paths.set(name, [p, end]);
  if (!jobs.length) return;
  const fills: [string, ScanFill][] = [];
  for (const j of jobs) {
    const [p, end] = paths.get(j.path)!;
    let fill: ScanFill;
    if (j.kind === 'fill') fill = scanFill(p, end, j.r, j.a, j.b, j.c, j.d, j.wide, j.odd, j.lo, j.hi);
    else {
      let st = strokers.get(j.version);
      if (!st) strokers.set(j.version, (st = new Stroker(j.version)));
      st.edges.clear(j.lo, j.hi);
      st.stroke(p, end, j.r, j.m, j.t, j.shape, j.pen);
      fill = st.edges.fill(true);
    }
    fills.push([j.key, fill]);
  }
  postMessage({ fills } satisfies FromWorker, { transfer: fills.map(([, f]) => f.rects.buffer) });
});
