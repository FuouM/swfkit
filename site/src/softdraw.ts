// The Canvas2D renderer of the player, in a worker (softworker.ts). It draws on the CPU, and a frame can take many
// seconds: at 2160p a frame has 16 times 2880 x 2160 samples or more. On the thread of the page, such a frame stops the
// page until it is done. In a worker the page goes on: its sound, its keys and its selects work, and `dispose` stops a
// frame in the middle.
// `draw` draws one frame at a time. Of the frames asked for meanwhile only the newest is drawn.
// `play` and `ahead` use more workers, each with a playback of its own: a worker takes the next frame before it is
// needed. Playback shows as many frames as the CPU gives, each at the time of the sound: when the workers cannot give
// all of them, they leave out frames at even distances (`nextTick`). A video that is rendered gets every frame.
import type { Matrix, SwfDoc } from '../../src/format/doc';
import type { SwfMedia } from '../../src/library';
import { imageBytes } from '../../src/texels';

/** The movie of a worker: the playback has the mods `mods` and steady lines or not (playback.ts). */
export interface SoftMovie {
  name: string;
  doc: SwfDoc;
  mods: readonly string[];
  steady: boolean;
  images: Map<number, ImageData>;
  halves: Map<number, ImageData>;
}

/** One frame: `tick` under `view` (twips to px; `px`: px a stage px) on a black picture of `w` x `h` px. */
export interface SoftJob {
  tick: number;
  w: number;
  h: number;
  view: Matrix;
  px: number;
  /** The clicks on the surprises of the movie. Null: it has none. */
  clicks: ReadonlyMap<string, readonly number[]> | null;
  /** The video frames of the tick: the id of the stream, the place ratio, the frame. They go to the worker. */
  videos: [number, number, VideoFrame][];
}

/** A frame that is done: its px (RGBA), the time it took (ms) and the filter kinds that the renderer leaves out. */
export interface SoftPicture { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number; ms: number; unsupported: string[] }

export type ToSoft = { movie: SoftMovie } | { job: SoftJob };
export type FromSoft = { picture: SoftPicture } | { error: string };

interface Asked { job: () => SoftJob; done: (p: SoftPicture | null) => void; fail: (e: Error) => void }

/** The frames to make ahead of `tick`, the one that is needed now. */
export interface Plan {
  tick: number;
  /** The last frame of the movie. */
  end: number;
  /** The frames that play in a second. 0: every frame is needed (a render of the video), at any speed. */
  fps: number;
  job: (tick: number) => SoftJob;
  /** A frame of `play` is ready for `take`. */
  ready?: () => void;
  /** A frame of `play` failed. */
  failed?: (e: Error) => void;
}

/** A frame of a plan: its picture when it is made, and who waits for it (`draw`). */
interface Ahead { picture: SoftPicture | null; wait: Asked | null }

/** A worker and its frame: one of `draw`, or one of a plan and its tick. `up`: it has given a frame. */
interface Member { worker: Worker; asked: Asked | null; ahead: Ahead | null; tick: number; since: number; up: boolean }

/** Frames at most that wait for their time, for each worker. */
const WAITING = 2;
/** The memory for the workers (bytes): the playback of one, and its buffers for each px of the frame. */
const MEMORY = 1.2e9, PLAYBACK = 1e8, PER_PX = 40;

/** The workers for frames of `w` x `h` px on a machine with `cores` threads: the page and the browser keep two. */
export function softWorkers(w: number, h: number, cores: number): number {
  return Math.max(1, Math.min(6, cores - 2, Math.floor(MEMORY / (PLAYBACK + PER_PX * w * h))));
}

/** The next tick for a worker without work, or null: the frames so far are enough. `last`: the last tick that went to
 *  a worker (-1: none). `ms`: the time of a frame. */
export function nextTick(p: Pick<Plan, 'tick' | 'end' | 'fps'>, last: number, ms: number, workers: number): number | null {
  let t: number, most: number;
  if (p.fps === 0) {
    t = Math.max(last + 1, p.tick);
    most = p.tick + workers * WAITING;
  } else {
    // the ticks that go by while a frame is made: a frame that starts now is ready that much later
    const lead = Math.ceil((ms * p.fps) / 1000);
    const step = Math.max(1, Math.ceil((ms * 1.1 * p.fps) / 1000 / workers));
    t = Math.max(last + step, p.tick + lead);
    most = p.tick + lead + workers * WAITING * step;
  }
  return t <= p.end && t <= most ? t : null;
}

/** The bitmaps as bytes: a worker cannot be sure to get the px of an ImageBitmap without a change. */
const bytesOf = (images: ReadonlyMap<number, CanvasImageSource> | undefined) => new Map([...(images ?? [])].map(([id, img]): [number, ImageData] => {
  const { width: w, height: h } = img as ImageBitmap;
  return [id, new ImageData(new Uint8ClampedArray(imageBytes(img, w, h)), w, h)];
}));

export class SoftDraw {
  private members: Member[] = [];
  /** The frame of `draw` that a worker makes, and the one after it. */
  private now: Asked | null = null;
  private next: Asked | null = null;
  private plan: Plan | null = null;
  /** The frames of the plan by tick, the last tick that went to a worker, and the time of a frame (ms). */
  private frames = new Map<number, Ahead>();
  private last = -1;
  private ms = 0;
  private ended = false;
  /** A worker ended by itself. */
  private broken: Error | null = null;

  /** `workers`: at most so many. The first starts now, the others when a plan needs them. */
  constructor(private readonly movie: Omit<SoftMovie, 'images' | 'halves'>, private readonly media: Pick<SwfMedia, 'images' | 'halves'>, private readonly workers = 1) {
    this.start();
  }

  private start() {
    const worker = new Worker(new URL('./softworker.ts', import.meta.url), { type: 'module' });
    const m: Member = { worker, asked: null, ahead: null, tick: -1, since: 0, up: false };
    this.members.push(m);
    worker.addEventListener('message', (e: MessageEvent<FromSoft>) => {
      const { asked, tick, up } = m, plan = this.plan;
      const failure = 'error' in e.data ? new Error(e.data.error) : null, picture = 'error' in e.data ? null : e.data.picture;
      // the frame of a plan that ended is of no use
      const ahead = this.frames.get(tick) === m.ahead ? m.ahead : null;
      m.asked = m.ahead = null;
      m.up = true;
      if (asked) this.now = null;
      // the first frame of a worker has its start in it
      if (picture && up) this.ms = this.ms ? this.ms * 0.7 + (performance.now() - m.since) * 0.3 : performance.now() - m.since;
      else if (picture && !this.ms) this.ms = picture.ms;
      if (ahead) {
        if (ahead.wait || failure) this.frames.delete(tick);
        else ahead.picture = picture;
      }
      const wait = asked ?? ahead?.wait;
      this.run();
      if (wait) {
        if (failure) wait.fail(failure);
        else wait.done(picture);
      } else if (ahead && plan) {
        if (failure) plan.failed?.(failure);
        else plan.ready?.();
      }
    });
    worker.addEventListener('error', (e) => {
      const err = this.broken = new Error(e.message || 'the worker stopped'), plan = this.plan;
      const left = this.waiting();
      this.clear();
      for (const a of left) a.fail(err);
      if (!left.length) plan?.failed?.(err);
    });
    worker.postMessage({ movie: { ...this.movie, images: bytesOf(this.media.images), halves: bytesOf(this.media.halves) } } satisfies ToSoft);
  }

  /** Everyone who waits for a frame. */
  private waiting(): Asked[] {
    return [this.now, this.next, ...[...this.frames.values()].map((f) => f.wait)].filter((a) => a !== null);
  }

  private clear() {
    this.now = this.next = this.plan = null;
    this.frames.clear();
    this.last = -1;
  }

  /** True while a frame that is needed now is under way. */
  get busy(): boolean { return this.now !== null || this.plan !== null; }

  /** Draws the frame that `job` gives when a worker takes it. Null: a newer frame took its place, or `dispose`. `tick`:
   *  the tick of the frame, when a plan can have it already. */
  draw(job: () => SoftJob, tick = -1): Promise<SoftPicture | null> {
    return new Promise((done, fail) => {
      if (this.broken) return fail(this.broken);
      if (this.ended) return done(null);
      const ahead = this.frames.get(tick);
      if (ahead?.picture) {
        this.frames.delete(tick);
        return done(ahead.picture);
      }
      if (ahead) {
        ahead.wait?.done(null);
        ahead.wait = { job, done, fail };
        return;
      }
      this.next?.done(null);
      this.next = { job, done, fail };
      this.run();
    });
  }

  /** Playback is at `plan.tick`: the workers make the frames after it. Call it on each new tick, then `take`. */
  play(plan: Plan) {
    if (this.broken || this.ended) return;
    // a jump of the time: what was made ahead does not come up
    if (this.plan && (plan.tick < this.plan.tick || plan.tick > this.plan.tick + plan.fps)) this.stop();
    this.ahead(plan);
  }

  /** The workers make the frames from `plan.tick` on. */
  ahead(plan: Plan) {
    if (this.broken || this.ended) return;
    this.plan = plan;
    // a render asks for no frame that repeats the one before it
    if (plan.fps === 0) for (const [t, f] of this.frames) if (t < plan.tick && !f.wait) this.frames.delete(t);
    this.run();
  }

  /** The newest frame of `play` up to `tick`, or null when there is no new one. */
  take(tick: number): { tick: number; picture: SoftPicture } | null {
    let best: { tick: number; picture: SoftPicture } | null = null;
    for (const [t, f] of this.frames) if (t <= tick && f.picture && (!best || t > best.tick)) best = { tick: t, picture: f.picture };
    if (!best) return null;
    for (const [t, f] of this.frames) if (t <= best.tick && f.picture) this.frames.delete(t);
    this.run();
    return best;
  }

  /** Ends the plan and lets go of its frames. */
  stop() {
    this.plan = null;
    this.last = -1;
    for (const f of this.frames.values()) f.wait?.done(null);
    this.frames.clear();
  }

  /** Gives the workers without work their next frames. */
  private run() {
    if (this.broken || this.ended) return;
    for (const m of this.members) {
      if (m.asked || m.ahead) continue;
      let job: SoftJob;
      if (this.next && !this.now) {
        m.asked = this.now = this.next;
        this.next = null;
        job = m.asked.job();
      } else {
        const t = this.plan && nextTick(this.plan, this.last, this.ms, this.workers);
        if (t === null) return;
        m.tick = this.last = t;
        this.frames.set(t, (m.ahead = { picture: null, wait: null }));
        job = this.plan!.job(t);
      }
      m.since = performance.now();
      m.worker.postMessage({ job } satisfies ToSoft, job.videos.map((v) => v[2]));
    }
    // all have work: one more, when the one before it is up (the page sends it the movie, which takes some ms)
    if (this.plan && this.members.length < this.workers && this.members.every((m) => m.up)) {
      this.start();
      this.run();
    }
  }

  /** Ends the workers, also in the middle of a frame, and frees their memory. */
  dispose() {
    this.ended = true;
    for (const m of this.members) m.worker.terminate();
    const left = this.waiting();
    this.members = [];
    this.clear();
    for (const a of left) a.done(null);
  }
}
