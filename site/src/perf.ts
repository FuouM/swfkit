// Frame times of a movie with mods, for the speed work on the renderers: the page draws every tick of the frames to
// play in order, as playback does, with the GPU renderer at a buffer of `h` px height. As the player does, it has the
// workers scan the fills of the next tick after each frame (`workers=0`: no workers) and draws at the frame rate of
// the movie (`pace=0`: each tick as soon as the one before is done).
// perf.html?m=<movie>&mods=<id,id>&h=<px height>&ticks=<from..to>&workers=<0|1>&pace=<0|1>
// `wasm=0`: the scans of the page run in TypeScript, not in WebAssembly (those of the workers do not change).
// `raster=0`: the GPU drops every draw before its px, so the CPU times are those of a fast GPU (no picture, no hash).
// `repeats=0`: draws the ticks too that show the picture of the tick before (the player leaves them out; with `hash=1`
// every tick draws, and the result has the ticks that the player would leave out).
// Per tick: cpu = the time of the draw calls and the prefetch on the CPU (display list, scan, uploads), gpu = the GPU
// time of the frame (timer query, when the browser has one), sync = the time until the frame is on the screen (a 1 px
// read). The page puts the result as JSON in `document.body.dataset.result`.
import { playRange } from '../../src/format/doc';
import * as THREE from 'three';
import { fitView } from '../../src/geom';
import { FSPass } from '../../src/gl';
import { SwfGpuRenderer } from '../../src/gpu';
import { loadSwfMovie } from '../../src/library';
import { modPlayback } from '../../src/mod';
import { clipPlayback } from '../../src/play';
import { useScanKernel } from '../../src/scankernel';
import { SamePicture } from '../../src/same';
import { ScanAhead, ScanPool } from '../../src/scanpool';
import { MODS } from '../../mods/index';

const q = new URLSearchParams(location.search);
const name = q.get('m') ?? 'chirumiru';
const ids = (q.get('mods') ?? '').split(',').filter(Boolean);
const height = Number(q.get('h') ?? 1080);
const workers = q.get('workers') !== '0';
const pace = q.get('pace') !== '0';
useScanKernel(q.get('wasm') !== '0');
const state = document.getElementById('state')!;

const { doc, media } = await loadSwfMovie(`${import.meta.env.BASE_URL}movies/${encodeURIComponent(name)}/`);
const mods = (MODS[name] ?? []).filter((d) => ids.includes(d.id));
const modded = mods.length ? modPlayback(doc, mods) : null;
const pb = modded ?? clipPlayback(doc);
const box = modded ? modded.player.box : doc.stage;
const h = height, w = Math.round((h * box.width) / box.height);
const canvas = document.createElement('canvas');
canvas.style.width = '480px';
document.body.append(canvas);
const gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
gl.setPixelRatio(1);
gl.setSize(w, h, false);
const ctx = gl.getContext();
if (!(ctx instanceof WebGL2RenderingContext)) throw new Error('no WebGL2');
const glc: WebGL2RenderingContext = ctx;
const timer = glc.getExtension('EXT_disjoint_timer_query_webgl2');
const info = glc.getExtension('WEBGL_debug_renderer_info');
const out = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
const screen = new FSPass(/* glsl */ `
uniform sampler2D src;
void main() {
  vec4 c = texelFetch(src, ivec2(gl_FragCoord.xy), 0);
  vec3 l = clamp(c.rgb, 0.0, 1.0);
  vec3 s = mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l));
  fragColor = vec4(s * c.a, 1.0);
}`, { src: { value: out.texture } });
screen.warm(gl);
const gpu = new SwfGpuRenderer(gl, pb.player, media, w, h);
gpu.warm();
// the players of the scans ahead, `lead` ticks ahead (default: half a second)
const lead = Number(q.get('lead') ?? Math.max(6, Math.round(doc.fps * 0.5)));
const ahead = workers ? new ScanAhead(() => (mods.length ? modPlayback(doc, mods) : clipPlayback(doc)).player, new ScanPool(), lead) : null;

const frames = playRange(doc).frames;
const spec = /^(\d+)\.\.(\d+)$/.exec(q.get('ticks') ?? '');
const from = spec ? Number(spec[1]) : 0, to = spec ? Math.min(Number(spec[2]), frames - 1) : frames - 1;
const n = to - from + 1;
const cpu = new Float64Array(n), gpuMs = new Float64Array(n).fill(-1), sync = new Float64Array(n);
const pending: [number, WebGLQuery][] = [];
const px = new Uint8Array(4);
// `hash=1`: a hash of each frame (all px read back; slow), to compare runs with and without workers
const hashes = q.get('hash') === '1' ? new Uint32Array(n) : null;
const same = new SamePicture(), left: number[] = [];
const all = hashes ? new Uint8Array(w * h * 4) : null;

/** Reads the timer queries whose result is in. */
function drain() {
  while (pending.length) {
    const [i, qy] = pending[0]!;
    if (!glc.getQueryParameter(qy, glc.QUERY_RESULT_AVAILABLE)) return;
    if (!glc.getParameter(timer!.GPU_DISJOINT_EXT)) gpuMs[i] = Number(glc.getQueryParameter(qy, glc.QUERY_RESULT)) / 1e6;
    glc.deleteQuery(qy);
    pending.shift();
  }
}

const viewAt = (tick: number) => fitView(modded ? modded.player.view(tick) : doc.stage, w, h);
const ahead1 = (tick: number) => ahead?.run(gpu, tick, pb.offset + to, (t) => {
  const v = viewAt(t);
  return { view: v, px: v.a * 20 };
});
// `warm=<s>` (default 1): the first tick stays on the screen that long first, as when a paused player starts
const first = viewAt(pb.offset + from);
gpu.begin([0, 0, 0, 255]);
gpu.draw(pb.offset + from, first, first.a * 20);
gpu.end(out);
for (const until = performance.now() + Number(q.get('warm') ?? 1) * 1000; performance.now() < until;) {
  ahead1(pb.offset + from);
  await new Promise((r) => requestAnimationFrame(r));
}
if (q.get('raster') === '0') glc.enable(glc.RASTERIZER_DISCARD);
const start = performance.now();
for (let i = 0; i < n; i++) {
  const tick = pb.offset + from + i;
  const view = viewAt(tick);
  const qy = timer ? glc.createQuery() : null;
  if (qy) glc.beginQuery(timer!.TIME_ELAPSED_EXT, qy);
  const t0 = performance.now();
  const repeat = !media.videos.size && same.next(pb.player.at(tick), view, view.a * 20);
  if (repeat) left.push(from + i);
  if (!repeat || hashes || q.get('repeats') === '0') {
    gpu.begin([0, 0, 0, 255]);
    gpu.draw(tick, view, view.a * 20);
    gpu.end(out);
    screen.render(gl, null);
  }
  ahead1(tick);
  const t1 = performance.now();
  if (qy) { glc.endQuery(timer!.TIME_ELAPSED_EXT); pending.push([i, qy]); }
  glc.readPixels(0, 0, 1, 1, glc.RGBA, glc.UNSIGNED_BYTE, px);
  if (hashes && all) {
    glc.readPixels(0, 0, w, h, glc.RGBA, glc.UNSIGNED_BYTE, all);
    let x = 0x811c9dc5;
    for (let k = 0; k < all.length; k++) x = Math.imul(x ^ all[k]!, 0x01000193);
    hashes[i] = x >>> 0;
  }
  cpu[i] = t1 - t0;
  sync[i] = performance.now() - t0;
  if (i % 64 === 63) state.textContent = `${name} ${ids.join('+') || 'original'} ${w}x${h}: ${i + 1} / ${n}`;
  // the next tick at its time (the workers' results come in meanwhile)
  const wait = pace ? start + ((i + 1) * 1000) / doc.fps - performance.now() : 0;
  if (pace || i % 64 === 63) {
    await new Promise((r) => setTimeout(r, Math.max(0, wait)));
    drain();
  }
}
for (let k = 0; pending.length && k < 100; k++) {
  await new Promise((r) => requestAnimationFrame(r));
  drain();
}

const BUDGET = 1000 / 60;
const ms = (x: number) => Math.round(x * 100) / 100;
function stats(a: Float64Array) {
  const v = [...a].filter((x) => x >= 0).sort((x, y) => x - y);
  const at = (p: number) => ms(v[Math.min(v.length - 1, Math.floor(p * v.length))] ?? -1);
  return { p50: at(0.5), p99: at(0.99), max: ms(v[v.length - 1] ?? -1), over: v.filter((x) => x > BUDGET).length };
}
function worst(a: Float64Array, k: number) {
  return [...a.keys()].sort((x, y) => a[y]! - a[x]!).slice(0, k).map((i) => [from + i, ms(a[i]!)]);
}
// the times of each tick too: the GPU is shared with other programs, so a caller can take the least time of a tick
// over several runs
const result = {
  movie: name, mods: ids, w, h, from, ticks: n,
  gpuName: info ? glc.getParameter(info.UNMASKED_RENDERER_WEBGL) : '?',
  cpu: stats(cpu), gpu: timer ? stats(gpuMs) : null, sync: stats(sync),
  worstCpu: worst(cpu, 12), worstGpu: timer ? worst(gpuMs, 12) : [], worstSync: worst(sync, 12),
  cpuAll: [...cpu].map(ms), gpuAll: [...gpuMs].map(ms), hashes: hashes ? [...hashes] : null, repeats: left,
};
state.textContent = JSON.stringify(result, null, 1);
document.body.dataset.result = JSON.stringify(result);
