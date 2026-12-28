// The Canvas2D renderer of the web player in its worker (site/src/softdraw.ts): the page goes on while a frame is drawn.
import { afterEach, expect, test } from 'bun:test';
import './canvas';
import { benchMovie } from '../bench/movie';
import { SoftDraw, type SoftJob, type ToSoft } from '../site/src/softdraw';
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
