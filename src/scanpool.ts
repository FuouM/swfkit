// Scans of fill paths (scan.ts) in workers, ahead of the frame that needs them. During playback a second player of
// the movie runs a few ticks ahead of the shown tick (ScanAhead). The GPU renderer finds the fills of each tick it
// passes (`SwfGpuRenderer.prefetch`) and sends the ones it has no samples for here. A worker keeps the paths that it
// got once. The result goes into the cache of the renderer, so the frame finds it there. A result that comes too
// late does no harm: the frame scans the fill itself.
import type { Matrix, PathData } from './format/doc';
import type { SwfGpuRenderer } from './gpu';
import { ModPlayer } from './mod';
import type { SwfPlayer } from './play';
import { SamePicture } from './same';
import type { ScanFill } from './scan';
import { sentRects, type SentRects, type SpanPack, type SpanRuns } from './spans';
import type { Pen, StrokeShape } from './stroker';

/** One scan: `key` names the result, `path` the path (with the document). A fill has the arguments of `scanFill`, a
 *  line those of `Stroker.stroke` (the stroker of SWF version `version`). `lo` to `hi` - 1: the rows to find. */
export type ScanJob = { key: string; path: string; r: number; lo: number; hi: number } & (
  | { kind: 'fill'; a: number; b: number; c: number; d: number; wide: boolean; odd: number }
  | { kind: 'line'; m: Matrix; t: number; pen: Pen; shape: StrokeShape; version: number }
);

/** A message to a worker: paths to keep (path name, path, morph end), path names to forget (a prefix), scans, and
 *  the span runs of a frame to find (spans.ts). */
export interface ToWorker {
  forget?: string;
  paths: [string, PathData, PathData | undefined][];
  jobs: ScanJob[];
  runs?: { key: string; pack: SpanPack };
}

/** A message from a worker, one for each message to it with work: the results of its scans by key, or the span runs of
 *  a frame (`SpanRuns.float`). */
export type FromWorker = { fills: [string, ScanFill][] } | { key: string; float: Uint8Array };

interface Slot {
  worker: Worker;
  /** The path names this worker has. */
  has: Set<string>;
  /** The rectangles of layers this worker has (span run jobs). */
  sentRects: SentRects;
  /** The work of each message sent and not back yet, in order, and its sum (`workOf`; a span run job: 1). */
  sent: number[];
  busy: number;
}

/** The work of a scan, about the numbers of its path: a line has two sides, joins and caps. */
const workOf = (job: ScanJob, path: PathData) => 64 + path.length * (job.kind === 'line' ? 4 : 1);
/** The work of one message to a scan worker. Each message costs both threads time, so small scans go together. */
const MESSAGE_WORK = 1 << 13;
/** The work a scan worker holds (it gets no more messages from there on): some tens of ms. Enough that it keeps
 *  working while a long frame holds up the main thread, which sends the next jobs. Jobs still in the queue can be
 *  left out when a frame did them itself (`drop`). */
const WORKER_WORK = 1 << 17;

/** A scan that waits or is out. */
interface Waiting { job: ScanJob; get: () => [PathData, PathData?]; done: (fill: ScanFill) => void }

/** Workers that scan fill paths, and workers that find span runs (made at the first `spans`: a span run job takes
 *  tens of ms, and scans must not wait behind it). Jobs wait in a queue in the order they came and go to the next
 *  worker that is free, so a slow job holds up one worker only. One pool can serve renderers of many movies. */
export class ScanPool {
  private slots: Slot[] = [];
  private spanSlots: Slot[] = [];
  private scanQueue: Waiting[] = [];
  private spanQueue: { key: string; runs: SpanRuns }[] = [];
  private docs = new WeakMap<object, number>();
  private nextDoc = 0;
  /** The scans that wait or are out, and the span runs that are out, by key. */
  private scans = new Map<string, Waiting>();
  private runs = new Map<string, (float: Uint8Array) => void>();

  /** `size` scan workers (default: the cores less four, 1 to 6) and `spanSize` span run workers (default: a quarter
   *  of the cores, 2 to 4: a frame with many layers takes one of them for tens of ms). */
  constructor(
    size = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 4)),
    private readonly spanSize = Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 4))),
  ) {
    for (let i = 0; i < size; i++) this.slots.push(this.slot(() => this.pumpScans()));
  }

  private slot(pump: () => void): Slot {
    const worker = new Worker(new URL('./scanworker.ts', import.meta.url), { type: 'module' });
    const slot: Slot = { worker, has: new Set(), sentRects: sentRects(), sent: [], busy: 0 };
    worker.addEventListener('message', (e: MessageEvent<FromWorker>) => {
      slot.busy -= slot.sent.shift() ?? 0;
      const r = e.data;
      if ('float' in r) {
        this.runs.get(r.key)?.(r.float);
        this.runs.delete(r.key);
      } else for (const [key, fill] of r.fills) {
        const w = this.scans.get(key);
        this.scans.delete(key);
        w?.done(fill);
      }
      pump();
    });
    return slot;
  }

  /** The worker with the least work, or null: each has `most` or more. */
  private free(slots: Slot[], most: number): Slot | null {
    let best: Slot | null = null;
    for (const s of slots) if (s.busy < most && (!best || s.busy < best.busy)) best = s;
    return best;
  }

  /** Sends waiting scans to the free workers, with the paths they do not have. */
  private pumpScans() {
    const q = this.scanQueue;
    let i = 0;
    for (let slot = this.free(this.slots, WORKER_WORK); slot && i < q.length; slot = this.free(this.slots, WORKER_WORK)) {
      const msg: ToWorker = { paths: [], jobs: [] };
      let work = 0;
      while (i < q.length && work < MESSAGE_WORK) {
        const w = q[i++]!, { job } = w;
        // a frame did it itself (`drop`)
        if (this.scans.get(job.key) !== w) continue;
        const [p, end] = w.get();
        if (!slot.has.has(job.path)) {
          slot.has.add(job.path);
          msg.paths.push([job.path, p, end]);
        }
        msg.jobs.push(job);
        work += workOf(job, p);
      }
      if (!msg.jobs.length) break;
      slot.sent.push(work);
      slot.busy += work;
      slot.worker.postMessage(msg);
    }
    q.splice(0, i);
  }

  /** Sends waiting span runs to the free span run workers, two jobs each at most. */
  private pumpSpans() {
    for (let slot = this.free(this.spanSlots, 2); slot && this.spanQueue.length; slot = this.free(this.spanSlots, 2)) {
      const { key, runs } = this.spanQueue.shift()!, pack = runs.pack(slot.sentRects);
      slot.sent.push(1);
      slot.busy++;
      slot.worker.postMessage({ paths: [], jobs: [], runs: { key, pack } } satisfies ToWorker, [pack.rects.buffer]);
    }
  }

  /** The name prefix of the paths of document `doc`. */
  private prefix(doc: object): string {
    let n = this.docs.get(doc);
    if (n === undefined) this.docs.set(doc, (n = this.nextDoc++));
    return `${n}/`;
  }

  /** True while a scan of `key` (a fill of document `doc`) waits or is out. */
  pending(doc: object, key: string): boolean {
    return this.scans.has(this.prefix(doc) + key);
  }

  /** A frame found the rows `lo` to `hi` - 1 of scan `key` of document `doc` itself: a scan that wants no more rows
   *  than these is left out. */
  drop(doc: object, key: string, lo: number, hi: number) {
    const k = this.prefix(doc) + key, w = this.scans.get(k);
    if (w && w.job.lo >= lo && w.job.hi <= hi) this.scans.delete(k);
  }

  /** Queues scans of fills of document `doc`. Each job names its path (`path`, a name in the document) and gives it
   *  (`get`) for a worker that does not have it. `done` gets each result. */
  run(doc: object, jobs: { job: ScanJob; get: () => [PathData, PathData?] }[], done: (key: string, fill: ScanFill) => void) {
    const pre = this.prefix(doc);
    for (const { job, get } of jobs) {
      const w: Waiting = { job: { ...job, key: pre + job.key, path: pre + job.path }, get, done: (fill) => done(job.key, fill) };
      this.scanQueue.push(w);
      this.scans.set(w.job.key, w);
    }
    this.pumpScans();
  }

  /** Queues the span runs of a frame of document `doc` (`key` names it). `done` gets the result of
   *  `SpanRuns.float`. */
  spans(doc: object, key: string, runs: SpanRuns, done: (float: Uint8Array) => void) {
    const pre = this.prefix(doc);
    while (this.spanSlots.length < this.spanSize) this.spanSlots.push(this.slot(() => this.pumpSpans()));
    this.runs.set(pre + key, done);
    this.spanQueue.push({ key: pre + key, runs });
    this.pumpSpans();
  }

  /** The workers drop the paths of `doc` (after its shape data changed). */
  forget(doc: object) {
    const pre = this.prefix(doc);
    for (const s of this.slots) {
      for (const k of [...s.has]) if (k.startsWith(pre)) s.has.delete(k);
      s.worker.postMessage({ forget: pre, paths: [], jobs: [] } satisfies ToWorker);
    }
  }

  dispose() {
    for (const s of [...this.slots, ...this.spanSlots]) s.worker.terminate();
    this.slots = [];
    this.spanSlots = [];
    this.scanQueue = [];
    this.spanQueue = [];
    this.scans.clear();
    this.runs.clear();
  }
}

/** The scans of the ticks ahead of playback. Two more players of the movie of the frames (with the same mods, from
 *  `make`) run ahead of the shown tick: one `lead` ticks ahead, for which the renderer has the fills and lines
 *  scanned, and one two thirds as far, for which the renderer has the span runs found (its samples are in by then). */
export class ScanAhead {
  private player: SwfPlayer;
  private runsPlayer: SwfPlayer;
  /** The next tick to plan, and the next tick to find the span runs of. */
  private next = -1;
  private nextRuns = -1;
  /** A tick with the picture of the tick before it is planned already. */
  private same = new SamePicture();
  private sameRuns = new SamePicture();

  constructor(make: () => SwfPlayer, private readonly pool: ScanPool, private readonly lead: number) {
    this.player = make();
    this.runsPlayer = make();
  }

  /** After the frame of `tick` (or while `tick` stays on the screen): plans the ticks after it up to `tick` + lead (at
   *  most `last`) that are not planned yet, then the span runs of one tick up to two thirds of the lead. `view` gives
   *  the view and the px of a tick (as for `draw`). After a seek it starts again after `tick`. */
  run(gpu: SwfGpuRenderer, tick: number, last: number, view: (tick: number) => { view: Matrix; px: number }) {
    const to = Math.min(last, tick + this.lead);
    if (this.next <= tick || this.next > to + 1) { this.next = tick + 1; this.same.reset(); }
    for (; this.next <= to; this.next++) {
      const v = view(this.next), root = this.player.at(this.next);
      if (!this.same.next(root, v.view, v.px)) gpu.prefetch(root, v.view, v.px, this.pool, this.next - tick);
    }
    // at two thirds of the lead (a nearer tick could not be found in time): one walk a frame, two while it is behind.
    // A tick whose samples are not all in yet is tried again on the next frame, until it is nearer than a third of
    // the lead: then the frame finds it itself, and the workers keep their time for the ticks after it. While the
    // same tick stays (paused) there is time for the nearest ticks too, so playback starts with them found.
    const still = tick === this.shown;
    // just paused: back to the nearest tick (the ticks found already cost no walk)
    if (still && !this.paused) this.runsFrom(tick + 1);
    this.paused = still;
    this.shown = tick;
    const runsTo = Math.min(last, tick + Math.ceil((this.lead * 2) / 3));
    const near = still ? tick : tick + Math.floor(this.lead / 3);
    if (this.nextRuns <= near || this.nextRuns > runsTo + 1) this.runsFrom(still ? tick + 1 : runsTo);
    let walks = this.nextRuns < runsTo ? 2 : 1;
    for (; walks > 0 && this.nextRuns <= runsTo; this.nextRuns++) {
      const v = view(this.nextRuns), root = this.runsPlayer.at(this.nextRuns);
      if (this.sameRuns.next(root, v.view, v.px) && gpu.repeatRuns(this.nextRuns - 1, this.nextRuns, v.view, v.px)) continue;
      const r = gpu.prepareRuns(this.nextRuns, root, v.view, v.px, this.pool);
      if (r === 'missing') { this.sameRuns.reset(); break; }
      if (r === 'sent') walks--;
    }
  }
  /** The tick of the last `run`, and whether it was the same as the one before. */
  private shown = -1;
  private paused = false;

  /** The next tick to find the span runs of is `tick`, which need not follow the last one. */
  private runsFrom(tick: number) {
    this.nextRuns = tick;
    this.sameRuns.reset();
  }

  /** The edits of a mod changed (`ModPlayer.refresh`): plans the ticks ahead again. */
  refresh() {
    for (const p of [this.player, this.runsPlayer]) if (p instanceof ModPlayer) p.refresh();
    this.reset();
  }

  /** Plans again from the next frame (a new renderer has an empty cache). */
  reset() {
    this.next = -1;
    this.same.reset();
    this.runsFrom(-1);
  }
}
