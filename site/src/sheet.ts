// A contact sheet of a movie with mods, for the authors of mods: one picture per tick, drawn by the GPU renderer.
// sheet.html?m=<movie>&mods=<id,id>&ticks=<a,b,c | from..to/step>&w=<cell width px>
// The page sets `document.body.dataset.done` when the last picture is drawn.
import * as THREE from 'three';
import { fitView } from '../../src/geom';
import { FSPass } from '../../src/gl';
import { SwfGpuRenderer } from '../../src/gpu';
import { loadModMedia, loadSwfMovie } from '../../src/library';
import { modPlayback } from '../../src/mod';
import { clipPlayback } from '../../src/play';
import { MODS } from '../../mods/index';

const q = new URLSearchParams(location.search);
const name = q.get('m') ?? 'chirumiru';
const ids = (q.get('mods') ?? '').split(',').filter(Boolean);
const cellW = Number(q.get('w') ?? 384);
const state = document.getElementById('state')!;
const grid = document.getElementById('grid')!;

/** The ticks of `spec`: a list (`1,2,3`) or a range with a step (`0..3797/60`). */
function ticksOf(spec: string, last: number): number[] {
  const r = /^(\d+)\.\.(\d+)(?:\/(\d+))?$/.exec(spec);
  if (!r) return spec.split(',').filter(Boolean).map(Number);
  const out: number[] = [];
  for (let t = Number(r[1]); t <= Math.min(last, Number(r[2])); t += Number(r[3] ?? 1)) out.push(t);
  return out;
}

const movieUrl = `${import.meta.env.BASE_URL}movies/${encodeURIComponent(name)}/`;
const { doc, media } = await loadSwfMovie(movieUrl);
const mods = (MODS[name] ?? []).filter((d) => ids.includes(d.id));
const modded = mods.length ? modPlayback(doc, mods) : null;
if (modded) await loadModMedia(movieUrl, modded.player.doc, media);
const pb = modded ?? clipPlayback(doc);
const box = modded ? modded.player.box : doc.stage;
const w = cellW, h = Math.round((cellW * box.height) / box.width);
const glCanvas = document.createElement('canvas');
const gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: false });
gl.setPixelRatio(1);
gl.setSize(w, h, false);
const out = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
const screen = new FSPass(/* glsl */ `
uniform sampler2D src;
void main() {
  vec4 c = texelFetch(src, ivec2(gl_FragCoord.xy), 0);
  vec3 l = clamp(c.rgb, 0.0, 1.0);
  vec3 s = mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l));
  fragColor = vec4(s * c.a, 1.0);
}`, { src: { value: out.texture } });
const gpu = new SwfGpuRenderer(gl, pb.player, media, w, h);
gpu.warm();
const ticks = ticksOf(q.get('ticks') ?? '0..3797/120', (doc.sound?.frames ?? doc.root.frames.length) - 1);
let ms = 0;
for (const tick of ticks) {
  const view = fitView(modded ? modded.player.view(pb.offset + tick) : doc.stage, w, h);
  const t0 = performance.now();
  gpu.begin([0, 0, 0, 255]);
  gpu.draw(pb.offset + tick, view, view.a * 20);
  gpu.end(out);
  screen.render(gl, null);
  ms += performance.now() - t0;
  const fig = document.createElement('figure');
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  cv.getContext('2d')!.drawImage(glCanvas, 0, 0);
  const cap = document.createElement('figcaption');
  cap.textContent = `${tick} (${(tick / doc.fps).toFixed(2)} s)`;
  fig.append(cv, cap);
  grid.append(fig);
}
state.textContent = `${name} ${ids.join('+') || 'original'}: ${ticks.length} ticks, ${(ms / ticks.length).toFixed(1)} ms a picture`;
document.body.dataset.done = '1';
