// The page of tools/wide/check.ts. It draws each tick twice with the GPU renderer, in the box of the `wide` mod: the
// movie as it is (black outside its stage) and the movie with the mods. It sends the pixels to the tool.
// wide.html?m=<movie>&mods=<id,id>&from=<tick>&to=<tick>&w=<width px>&h=<height px>
// Each POST to /frames/<first tick> holds the frames of some ticks: for each tick the movie, then the mods (RGB).
import * as THREE from 'three';
import { fitView } from '../../src/geom';
import { FSPass } from '../../src/gl';
import { SwfGpuRenderer } from '../../src/gpu';
import { loadModMedia, loadSwfMovie } from '../../src/library';
import { modPlayback } from '../../src/mod';
import { clipPlayback, type SwfPlayer } from '../../src/play';
import { MODS } from '../../mods/index';

const q = new URLSearchParams(location.search);
const name = q.get('m')!, ids = (q.get('mods') ?? 'wide').split(',');
const from = Number(q.get('from')), to = Number(q.get('to')), w = Number(q.get('w')), h = Number(q.get('h'));
const state = document.getElementById('state')!;
/** Ticks in one POST. */
const BATCH = 32;

async function post(path: string, body: BodyInit) {
  const res = await fetch(path, { method: 'POST', body });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
}

async function run() {
  const movieUrl = `${import.meta.env.BASE_URL}movies/${encodeURIComponent(name)}/`;
  const { doc, media } = await loadSwfMovie(movieUrl);
  const plain = clipPlayback(doc), modded = modPlayback(doc, (MODS[name] ?? []).filter((m) => ids.includes(m.id)));
  await loadModMedia(movieUrl, modded.player.doc, media);
  const canvas = document.createElement('canvas');
  const gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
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
  const copy = document.createElement('canvas');
  copy.width = w;
  copy.height = h;
  const cx = copy.getContext('2d', { willReadFrequently: true })!;
  const renderer = (player: SwfPlayer) => {
    const gpu = new SwfGpuRenderer(gl, player, media, w, h);
    gpu.warm();
    return gpu;
  };
  const both = [{ gpu: renderer(plain.player), offset: plain.offset }, { gpu: renderer(modded.player), offset: modded.offset }];
  const size = w * h * 3;
  for (let first = from; first <= to; first += BATCH) {
    const n = Math.min(BATCH, to - first + 1), bytes = new Uint8Array(n * 2 * size);
    for (let i = 0; i < n; i++) {
      const view = fitView(modded.player.view(modded.offset + first + i), w, h);
      both.forEach(({ gpu, offset }, k) => {
        gpu.begin([0, 0, 0, 255]);
        gpu.draw(offset + first + i, view, view.a * 20);
        gpu.end(out);
        screen.render(gl, null);
        cx.drawImage(canvas, 0, 0);
        const px = cx.getImageData(0, 0, w, h).data;
        for (let s = 0, d = (i * 2 + k) * size; s < px.length; s += 4) {
          bytes[d++] = px[s]!;
          bytes[d++] = px[s + 1]!;
          bytes[d++] = px[s + 2]!;
        }
      });
    }
    await post(`/frames/${first}`, bytes);
    state.textContent = `${first + n - 1} / ${to}`;
  }
  await post('/done', '');
}

run().catch((e: unknown) => post('/failed', String(e instanceof Error ? e.stack : e)));
