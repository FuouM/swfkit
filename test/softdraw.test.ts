// The Canvas2D renderer of the web player in its worker (site/src/softdraw.ts): the page goes on while a frame is drawn.
import { afterEach, expect, test } from 'bun:test';
import './canvas';
import { benchMovie } from '../bench/movie';
import { nextTick, SoftDraw, softWorkers, type SoftJob, type ToSoft } from '../site/src/softdraw';
import { SwfRenderer } from '../src/draw';
import { fitView } from '../src/geom';
import { clipPlayback } from '../src/play';

const real = globalThis.Worker;
afterEach(() => { globalThis.Worker = real; });

const media = { images: new Map(), videos: new Map() };
const movie = () => ({ name: 'bench', doc: benchMovie(), mods: [], steady: false });
const job = (tick: number, w: number, h: number): SoftJob => {
  const view = fitView(benchMovie().stage, w, h);
  return { tick, w, h, view, px: view.a * 20, clicks: null, videos: [] };
};

/** The worker of the player in Bun. */
function useWorker() {
  globalThis.Worker = class extends real {
    constructor() { super(new URL('./softworker.ts', import.meta.url)); }
  } as typeof Worker;
}

test('the page goes on while a frame is drawn, and the frame is that of the renderer', async () => {
  useWorker();
  const soft = new SoftDraw(movie(), media), w = 512, h = 384;
  // the worker is up
  await soft.draw(() => job(0, 32, 24));
  let turns = 0;
  const timer = setInterval(() => turns++, 1);
  const p = (await soft.draw(() => job(30, w, h)))!;
  clearInterval(timer);
  soft.dispose();
  expect(p.ms).toBeGreaterThan(20);
  // a frame on this thread would leave no turn
  expect(turns).toBeGreaterThan(5);

  const ctx = new OffscreenCanvas(w, h).getContext('2d')!, { view, px } = job(30, w, h);
  ctx.fillRect(0, 0, w, h);
  new SwfRenderer(clipPlayback(benchMovie()).player, media).draw(ctx, 30, view, px);
  expect(Buffer.from(p.data).equals(Buffer.from(ctx.getImageData(0, 0, w, h).data))).toBe(true);
});

test('dispose stops a frame of 2160p in the middle', async () => {
  useWorker();
  const soft = new SoftDraw(movie(), media);
  await soft.draw(() => job(0, 32, 24));
  const frame = soft.draw(() => job(30, 2880, 2160));
  expect(soft.busy).toBe(true);
  soft.dispose();
  expect(await frame).toBeNull();
  expect(soft.busy).toBe(false);
  expect(await soft.draw(() => job(31, 32, 24))).toBeNull();
});

test('a frame without the memory for it fails, and the next one draws', async () => {
  useWorker();
  const soft = new SoftDraw(movie(), media);
  expect(soft.draw(() => job(0, 2 ** 20, 2 ** 20))).rejects.toThrow();
  // it waits for the end of the first
  expect((await soft.draw(() => job(0, 32, 24)))!.w).toBe(32);
  soft.dispose();
});

test('of the frames asked for while one is drawn only the newest is drawn', async () => {
  const got: ToSoft[] = [];
  let answer = (_: unknown) => {};
  globalThis.Worker = class {
    addEventListener(type: string, f: (e: unknown) => void) { if (type === 'message') answer = (data) => f({ data }); }
    postMessage(m: ToSoft) { got.push(m); }
    terminate() {}
  } as unknown as typeof Worker;
  const soft = new SoftDraw(movie(), media), ticks = () => got.flatMap((m) => ('job' in m ? [m.job.tick] : []));
  const frames = [1, 2, 3, 4].map((t) => soft.draw(() => job(t, 8, 6)));
  expect(ticks()).toEqual([1]);
  answer({ picture: 'a' });
  expect(ticks()).toEqual([1, 4]);
  answer({ picture: 'b' });
  expect(await Promise.all(frames as Promise<unknown>[])).toEqual(['a', null, null, 'b']);
});

/** Workers that answer when the test says so: `answer(k)` gives the frame of worker `k` (its tick as the picture). */
function useFakes() {
  const fakes: { got: ToSoft[]; answer: (error?: string) => void }[] = [];
  globalThis.Worker = class {
    listen = (_: unknown) => {};
    me = { got: [] as ToSoft[], answer: (error?: string) => {
      const last = this.me.got.at(-1)!;
      this.listen({ data: error ? { error } : { picture: { tick: 'job' in last ? last.job.tick : -1, ms: 50 } } });
    } };
    constructor() { fakes.push(this.me); }
    addEventListener(type: string, f: (e: unknown) => void) { if (type === 'message') this.listen = f; }
    postMessage(m: ToSoft) { this.me.got.push(m); }
    terminate() {}
  } as unknown as typeof Worker;
  return { fakes, ticks: (k: number) => fakes[k]!.got.flatMap((m) => ('job' in m ? [m.job.tick] : [])) };
}

test('the next tick keeps ahead of playback, and leaves out frames that the workers cannot give', () => {
  const p = { tick: 100, end: 1000, fps: 30 };
  // the first frame is the one on time
  expect(nextTick(p, -1, 0, 4)).toBe(100);
  // 100 ms a frame, 4 workers: all 30 frames a second, 3 ticks ahead and some that wait
  expect(nextTick(p, 103, 100, 4)).toBe(104);
  expect(nextTick(p, 110, 100, 4)).toBe(111);
  expect(nextTick(p, 111, 100, 4)).toBeNull();
  // playback went past the frames that were made: on from the tick that a new frame can still reach
  expect(nextTick(p, 90, 100, 4)).toBe(103);
  // 400 ms a frame: every fourth tick
  expect(nextTick(p, 120, 400, 4)).toBe(124);
  expect(nextTick(p, 999, 400, 4)).toBeNull();
  // a render takes every frame
  expect(nextTick({ ...p, fps: 0 }, 101, 400, 4)).toBe(102);
  expect(nextTick({ ...p, fps: 0 }, 108, 400, 4)).toBeNull();
});

test('large frames get fewer workers', () => {
  expect(softWorkers(1920, 1080, 16)).toBe(6);
  expect(softWorkers(3840, 2160, 16)).toBe(2);
  expect(softWorkers(1920, 1080, 4)).toBe(2);
  expect(softWorkers(1920, 1080, 2)).toBe(1);
  expect(softWorkers(15360, 8640, 16)).toBe(1);
});

test('playback starts the workers one by one, and shows the newest frame that is due', () => {
  const { fakes, ticks } = useFakes(), soft = new SoftDraw(movie(), media, 3);
  let ready = 0;
  const play = (tick: number) => soft.play({ tick, end: 1000, fps: 30, job: (t) => job(t, 8, 6), ready: () => ready++ });
  play(10);
  expect(fakes.length).toBe(1);
  expect(ticks(0)).toEqual([10]);
  fakes[0]!.answer();
  expect(ready).toBe(1);
  expect(fakes.length).toBe(2);
  fakes[1]!.answer();
  fakes[2]!.answer();
  const made = [0, 1, 2].flatMap(ticks);
  expect(new Set(made).size).toBe(made.length);
  // nothing is due before tick 10, then the newest one of those that are done
  expect(soft.take(9)).toBeNull();
  const second = ticks(1)[0]!;
  expect(second).toBeGreaterThan(10);
  expect(soft.take(second)!.tick).toBe(second);
  expect(soft.take(second)).toBeNull();
  // the time jumps back: the frames of before do not show, also those under way
  play(5);
  const now = soft.take(1000);
  expect(now).toBeNull();
  for (const f of fakes) f.answer();
  expect(soft.take(4)).toBeNull();
  soft.dispose();
});

test('a frame of a pause takes the first free worker, and one that a plan has made is not drawn again', async () => {
  const { fakes, ticks } = useFakes(), soft = new SoftDraw(movie(), media, 2);
  const plan = (tick: number) => soft.ahead({ tick, end: 12, fps: 0, job: (t) => job(t, 8, 6) });
  // a render: every frame once, in order for the one who asks
  const got: unknown[] = [];
  for (let t = 0; t <= 12; t++) {
    plan(t);
    const frame = soft.draw(() => job(t, 8, 6), t);
    for (const f of [...fakes].reverse()) if (f.got.length > 1) f.answer();
    got.push(((await frame) as unknown as { tick: number }).tick);
  }
  expect(got).toEqual(Array.from({ length: 13 }, (_, t) => t));
  expect([...ticks(0), ...ticks(1)].sort((a, b) => a - b)).toEqual(got as number[]);
  soft.stop();
  const frame = soft.draw(() => job(40, 8, 6), 40);
  expect([ticks(0).at(-1), ticks(1).at(-1)]).toContain(40);
  soft.dispose();
  expect(await frame).toBeNull();
});

test('two workers give the frames of the renderer', async () => {
  useWorker();
  const soft = new SoftDraw(movie(), media, 2), w = 96, h = 72, view = fitView(benchMovie().stage, w, h);
  const r = new SwfRenderer(clipPlayback(benchMovie()).player, media), ctx = new OffscreenCanvas(w, h).getContext('2d')!;
  for (let t = 3; t < 15; t++) {
    soft.ahead({ tick: t, end: 14, fps: 0, job: (k) => job(k, w, h) });
    const p = (await soft.draw(() => job(t, w, h), t))!;
    ctx.fillRect(0, 0, w, h);
    r.draw(ctx, t, view, view.a * 20);
    expect(Buffer.from(p.data).equals(Buffer.from(ctx.getImageData(0, 0, w, h).data))).toBe(true);
  }
  soft.dispose();
});
