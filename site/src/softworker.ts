// The worker of SoftDraw (softdraw.ts): makes the playback of the movie it gets and draws its frames with the Canvas2D
// renderer, one for each job, in order.
import { SwfRenderer } from '../../src/draw';
import type { SwfMedia } from '../../src/library';
import { loadMods } from '../../mods/load';
import { playbackOf, type Playback } from './playback';
import type { FromSoft, SoftJob, SoftMovie, SoftPicture, ToSoft } from './softdraw';

/** The clicks on the surprises. The mod of the surprises reads this map on each tick. */
const clicks = new Map<string, readonly number[]>();
let shownClicks = '[]';
/** The video frames of the job by stream and place ratio. */
const frames = new Map<string, VideoFrame>();
let playback: Playback | null = null, media: SwfMedia | null = null, renderer: SwfRenderer | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

async function open(m: SoftMovie) {
  const { surprises: def } = await loadMods(m.name);
  playback = playbackOf(m.name, m.doc, m.mods, def ? { def, clicks } : null, m.steady);
  // Texels takes the bytes of an ImageData as they are, and the renderer only asks a video stream for its frames
  const videos = new Map(Object.values(m.doc.characters).filter((c) => c.kind === 'video').map((c) => [c.id, { at: (n: number) => frames.get(`${c.id}:${n}`) ?? null }]));
  media = { images: m.images, halves: m.halves, videos } as unknown as SwfMedia;
}

function draw(job: SoftJob): SoftPicture {
  if (!playback || !media) throw new Error('no movie');
  const t0 = performance.now(), { w, h } = job;
  const key = JSON.stringify([...(job.clicks ?? [])]);
  if (key !== shownClicks) {
    shownClicks = key;
    clicks.clear();
    for (const [k, v] of job.clicks ?? []) clicks.set(k, v);
    playback.modded?.refresh();
  }
  if (ctx?.canvas.width !== w || ctx.canvas.height !== h) ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, w, h);
  renderer ??= new SwfRenderer(playback.player, media);
  renderer.draw(ctx, job.tick, job.view, job.px);
  const { data } = ctx.getImageData(0, 0, w, h);
  return { data, w, h, ms: performance.now() - t0, unsupported: renderer.unsupported };
}

/** The movie is open: the frames wait for it. */
let opened: Promise<void> = Promise.resolve();

addEventListener('message', (e: MessageEvent<ToSoft>) => {
  if ('movie' in e.data) opened = open(e.data.movie);
  else void answer(e.data.job);
});

async function answer(job: SoftJob) {
  for (const [id, n, f] of job.videos) frames.set(`${id}:${n}`, f);
  try {
    await opened;
    const picture = draw(job);
    postMessage({ picture } satisfies FromSoft, { transfer: [picture.data.buffer] });
  } catch (err) {
    // a frame that needs more memory than there is: the next one starts with a new renderer
    renderer = null;
    ctx = null;
    postMessage({ error: err instanceof Error ? err.message : String(err) } satisfies FromSoft);
  } finally {
    for (const f of frames.values()) f.close();
    frames.clear();
  }
}
