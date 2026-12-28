// The Canvas2D renderer of the player, in a worker (softworker.ts). It draws on the CPU, and a frame can take many
// seconds: at 2160p a frame has 16 times 2880 x 2160 samples or more. On the thread of the page, such a frame stops the
// page until it is done. In a worker the page goes on: its sound, its keys and its selects work, and `dispose` stops a
// frame in the middle.
// One frame is drawn at a time. Of the frames asked for meanwhile only the newest is drawn, so playback shows as many
// frames as the CPU gives, each at the time of the sound.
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

/** The bitmaps as bytes: a worker cannot be sure to get the px of an ImageBitmap without a change. */
const bytesOf = (images: ReadonlyMap<number, CanvasImageSource> | undefined) => new Map([...(images ?? [])].map(([id, img]): [number, ImageData] => {
  const { width: w, height: h } = img as ImageBitmap;
  return [id, new ImageData(new Uint8ClampedArray(imageBytes(img, w, h)), w, h)];
}));

export class SoftDraw {
  private worker: Worker | null;
  /** The frame that the worker draws, and the one after it. */
  private now: Asked | null = null;
  private next: Asked | null = null;
  /** The worker ended by itself. */
  private broken: Error | null = null;

  constructor(movie: Omit<SoftMovie, 'images' | 'halves'>, media: Pick<SwfMedia, 'images' | 'halves'>) {
    const worker = this.worker = new Worker(new URL('./softworker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (e: MessageEvent<FromSoft>) => {
      const asked = this.now;
      this.now = null;
      this.send();
      if ('error' in e.data) asked?.fail(new Error(e.data.error));
      else asked?.done(e.data.picture);
    });
    worker.addEventListener('error', (e) => {
      const err = this.broken = new Error(e.message || 'the worker stopped');
      const left = [this.now, this.next];
      this.now = this.next = null;
      for (const a of left) a?.fail(err);
    });
    worker.postMessage({ movie: { ...movie, images: bytesOf(media.images), halves: bytesOf(media.halves) } } satisfies ToSoft);
  }

  /** True while a frame is under way. */
  get busy(): boolean { return this.now !== null; }

  /** Draws the frame that `job` gives when the worker takes it. Null: a newer frame took its place, or `dispose`. */
  draw(job: () => SoftJob): Promise<SoftPicture | null> {
    return new Promise((done, fail) => {
      if (this.broken) return fail(this.broken);
      if (!this.worker) return done(null);
      this.next?.done(null);
      this.next = { job, done, fail };
      this.send();
    });
  }

  private send() {
    if (this.now || !this.next || !this.worker) return;
    this.now = this.next;
    this.next = null;
    const job = this.now.job();
    this.worker.postMessage({ job } satisfies ToSoft, job.videos.map((v) => v[2]));
  }

  /** Ends the worker, also in the middle of a frame, and frees its memory. */
  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.now?.done(null);
    this.next?.done(null);
    this.now = this.next = null;
  }
}
