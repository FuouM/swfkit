// The page side of a parity run (a host such as the pve CLI drives it): draws ticks of a movie folder at stage size
// (scale 1) with the GPU renderer or the Canvas2D reference, as the movie page shows them, and compares each with a
// Flash Player frame.
// A host page imports this module and calls it (for example with page.evaluate). State stays in the module between calls.
import * as THREE from 'three';
import type { SwfDoc } from './format/doc';
import { FSPass } from './gl';
import { SwfRenderer } from './draw';
import { fitView } from './geom';
import { SwfGpuRenderer } from './gpu';
import { loadSwfMovie, videoFrames, type SwfMedia } from './library';
import { clipPlayback, type SwfPlayer } from './play';

/** A channel difference above this counts a pixel as wrong (edge anti-aliasing stays below it on most pixels). */
export const BAD = 40;

export interface TickDiff {
  /** The Flash Player tick. */
  tick: number;
  /** The pve tick it was compared with, when not `tick` (the Flash frame showed another root frame). */
  pve?: number;
  /** Mean absolute RGB difference of the compared pixels, 0..255. */
  mean: number;
  /** Pixels with a channel difference above `BAD`, as a part of the compared pixels (the stage without the masks, 0..1). */
  bad: number;
  /** Box [x0, y0, x1, y1] (stage px, inclusive) of those pixels, or null. */
  box: [number, number, number, number] | null;
  /** The Flash Player frame is missing. */
  missing?: true;
}

export type Mask = [number, number, number, number];

interface State {
  doc: SwfDoc;
  media: SwfMedia;
  player: SwfPlayer;
  offset: number;
  w: number;
  h: number;
  oracle: string;
  draw: (tick: number) => Promise<void>;
  canvas: HTMLCanvasElement;
  read: CanvasRenderingContext2D;
  /** Flash tick -> the pve tick it showed, where they differ. */
  align: Record<number, number>;
  /** The boxes [x, y, w, h] (stage px) that the comparison leaves out. */
  masks: Mask[];
  /** 1 for each stage pixel in a mask. */
  skip: Uint8Array;
  /** The pixels that are not in a mask. */
  compared: number;
}

let st: State | null = null;

function linearToSrgb(src: THREE.Texture) {
  return new FSPass(/* glsl */ `
uniform sampler2D src;
void main() {
  // the target has the size of src: one texel per pixel
  vec4 c = texelFetch(src, ivec2(gl_FragCoord.xy), 0);
  vec3 l = clamp(c.rgb, 0.0, 1.0);
  vec3 s = mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l));
  fragColor = vec4(s * c.a, 1.0);
}`, { src: { value: src } });
}

/**
 * Opens movie folder `movie` (URL with a trailing slash) and the oracle frames at `oracle` (URL with a trailing slash).
 * `align` maps a Flash tick to the pve tick that it showed, where they differ (from the root frames of an AS3 movie).
 * The comparison leaves out the pixels in the boxes `masks` (stage px).
 */
export async function open(movie: string, oracle: string, renderer: 'gpu' | '2d', align: Record<number, number>, masks: Mask[]): Promise<{ w: number; h: number; frames: number }> {
  close();
  const { doc, media } = await loadSwfMovie(movie);
  const pb = clipPlayback(doc);
  const w = Math.round(doc.stage.width / 20), h = Math.round(doc.stage.height / 20);
  const view = fitView(doc.stage, w, h);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const readCanvas = document.createElement('canvas');
  readCanvas.width = w;
  readCanvas.height = h;
  const read = readCanvas.getContext('2d', { willReadFrequently: true })!;
  const feed = async (tick: number) => {
    if (!media.videos.size) return;
    const need = videoFrames(doc, pb.player.at(tick));
    await Promise.all([...need].map(([id, ns]) => media.videos.get(id)?.load([...ns])));
  };
  let draw: (tick: number) => Promise<void>;
  if (renderer === 'gpu') {
    const gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
    gl.setPixelRatio(1);
    gl.setSize(w, h, false);
    const out = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    const screen = linearToSrgb(out.texture);
    const r = new SwfGpuRenderer(gl, pb.player, media, w, h);
    // the Flash Player frames come from a screen with ClearType
    r.lcdText = true;
    r.warm();
    draw = async (tick) => {
      await feed(tick);
      r.begin([0, 0, 0, 255]);
      r.draw(tick, view, view.a * 20);
      r.end(out);
      screen.render(gl, null);
      read.drawImage(canvas, 0, 0);
    };
  } else {
    const ctx = canvas.getContext('2d')!;
    const r = new SwfRenderer(pb.player, media);
    r.lcdText = true;
    draw = async (tick) => {
      await feed(tick);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = 'black';
      ctx.fillRect(0, 0, w, h);
      r.draw(ctx, tick, view, view.a * 20);
      read.drawImage(canvas, 0, 0);
    };
  }
  const skip = new Uint8Array(w * h);
  for (const [mx, my, mw, mh] of masks) {
    const x1 = Math.min(w, Math.ceil(mx + mw)), y1 = Math.min(h, Math.ceil(my + mh));
    for (let y = Math.max(0, Math.floor(my)); y < y1; y++) skip.fill(1, y * w + Math.max(0, Math.floor(mx)), y * w + Math.max(x1, 0));
  }
  let compared = 0;
  for (let i = 0; i < skip.length; i++) compared += 1 - skip[i]!;
  if (!compared) throw new Error('the masks cover the whole stage');
  st = { doc, media, player: pb.player, offset: pb.offset, w, h, oracle, draw, canvas: readCanvas, read, align, masks, skip, compared };
  return { w, h, frames: pb.player.doc.root.frames.length };
}

export function close() {
  if (!st) return;
  for (const v of st.media.videos.values()) v.dispose();
  st = null;
}

/** The Flash Player frame of `tick` at stage size, or null when the oracle has none. */
async function oracleFrame(tick: number): Promise<ImageData | null> {
  const s = st!;
  const res = await fetch(`${s.oracle}${tick}.png`);
  if (!res.ok) return null;
  const bmp = await createImageBitmap(await res.blob());
  const c = new OffscreenCanvas(s.w, s.h).getContext('2d', { willReadFrequently: true })!;
  c.drawImage(bmp, 0, 0);
  bmp.close();
  return c.getImageData(0, 0, s.w, s.h);
}

/** The largest channel difference of pixel `i` of `a` and pixel `j` of `b`. */
function px(a: Uint8ClampedArray, i: number, b: Uint8ClampedArray, j: number): number {
  const o = i * 4, p = j * 4;
  return Math.max(Math.abs(a[o]! - b[p]!), Math.abs(a[o + 1]! - b[p + 1]!), Math.abs(a[o + 2]! - b[p + 2]!));
}

/** The smallest difference of pixel `i` of `a` to the pixels of `b` within 1 px of it. */
function near(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, h: number, i: number): number {
  const x = i % w, y = (i - x) / w;
  let m = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= h) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= w) continue;
      m = Math.min(m, px(a, i, b, yy * w + xx));
      if (m <= BAD) return m;
    }
  }
  return m;
}

/** Pixel `i` is wrong: it differs by more than `BAD`, and a shift of up to 1 px (edge anti-aliasing, rounding of an
 *  edge) does not explain it in either direction. */
function wrong(a: ImageData, b: ImageData, i: number): boolean {
  if (px(a.data, i, b.data, i) <= BAD) return false;
  return near(a.data, b.data, a.width, a.height, i) > BAD || near(b.data, a.data, a.width, a.height, i) > BAD;
}

function diff(a: ImageData, b: ImageData, skip: Uint8Array, compared: number): Omit<TickDiff, 'tick'> {
  let sum = 0, bad = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  const w = a.width, n = a.width * a.height;
  for (let i = 0; i < n; i++) {
    if (skip[i]) continue;
    const o = i * 4;
    sum += Math.abs(a.data[o]! - b.data[o]!) + Math.abs(a.data[o + 1]! - b.data[o + 1]!) + Math.abs(a.data[o + 2]! - b.data[o + 2]!);
    if (wrong(a, b, i)) {
      bad++;
      const x = i % w, y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { mean: sum / (3 * compared), bad: bad / compared, box: bad ? [x0, y0, x1, y1] : null };
}

/** The pve tick that Flash tick `tick` showed. */
const pveOf = (tick: number) => st!.align[tick] ?? tick;

/** Compares Flash ticks with the pve ticks they showed (pve ticks: 0 is the first frame to play). */
export async function compare(ticks: number[]): Promise<TickDiff[]> {
  const s = st!;
  const out: TickDiff[] = [];
  for (const tick of ticks) {
    const ref = await oracleFrame(tick);
    if (!ref) { out.push({ tick, mean: 0, bad: 0, box: null, missing: true }); continue; }
    const pve = pveOf(tick);
    await s.draw(s.offset + pve);
    out.push({ tick, ...(pve !== tick ? { pve } : {}), ...diff(s.read.getImageData(0, 0, s.w, s.h), ref, s.skip, s.compared) });
  }
  return out;
}
/** The pve frame of `tick` at stage size, as a PNG data URL. */
export async function frame(tick: number): Promise<string> {
  const s = st!;
  await s.draw(s.offset + pveOf(tick));
  return s.canvas.toDataURL('image/png');
}


/**
 * A sheet of rows pve | Flash Player | difference (white: none, grey: within tolerance, red: wrong), one row per tick,
 * each labelled. `crop` [x, y, w, h] (stage px) shows one part, `zoom` times bigger, without smoothing. The difference
 * has the colour of the sheet background in the masks, and each mask has an outline in the three pictures. Returns a
 * PNG data URL.
 */
export async function sheet(ticks: number[], crop?: [number, number, number, number], zoom = 1): Promise<string> {
  const s = st!;
  const label = 18;
  const [cx, cy, cw, ch] = crop ?? [0, 0, s.w, s.h];
  const tw = cw * zoom, th = ch * zoom;
  const c = document.createElement('canvas');
  c.width = Math.max(tw * 3 + 8, 560);
  c.height = ticks.length * (th + label + 4);
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#202020';
  g.fillRect(0, 0, c.width, c.height);
  const tile = document.createElement('canvas');
  tile.width = s.w;
  tile.height = s.h;
  const t2 = tile.getContext('2d')!;
  for (const [i, tick] of ticks.entries()) {
    const y = i * (th + label + 4);
    const ref = await oracleFrame(tick);
    await s.draw(s.offset + pveOf(tick));
    const mine = s.read.getImageData(0, 0, s.w, s.h);
    g.drawImage(s.canvas, cx, cy, cw, ch, 0, y + label, tw, th);
    if (ref) {
      t2.putImageData(ref, 0, 0);
      g.drawImage(tile, cx, cy, cw, ch, tw + 4, y + label, tw, th);
      const d = new ImageData(s.w, s.h);
      for (let k = 0; k < s.w * s.h; k++) {
        if (s.skip[k]) { d.data.set([32, 32, 32, 255], k * 4); continue; }
        const m = px(mine.data, k, ref.data, k), bad = m > BAD && wrong(mine, ref, k), v = 255 - Math.min(160, m * 3);
        d.data[k * 4] = bad ? 255 : v;
        d.data[k * 4 + 1] = bad ? 0 : v;
        d.data[k * 4 + 2] = bad ? 0 : v;
        d.data[k * 4 + 3] = 255;
      }
      t2.putImageData(d, 0, 0);
      g.drawImage(tile, cx, cy, cw, ch, tw * 2 + 8, y + label, tw, th);
    }
    // the outline of each mask, 1 px outside it, cut to the tile
    g.strokeStyle = '#f0f0f0';
    g.lineWidth = 1;
    for (let panel = 0; panel < 3; panel++) {
      g.save();
      g.beginPath();
      g.rect(panel * (tw + 4), y + label, tw, th);
      g.clip();
      for (const [mx, my, mw, mh] of s.masks) g.strokeRect(panel * (tw + 4) + (mx - cx) * zoom - 0.5, y + label + (my - cy) * zoom - 0.5, mw * zoom + 1, mh * zoom + 1);
      g.restore();
    }
    g.fillStyle = '#f0f0f0';
    g.font = '13px monospace';
    g.textBaseline = 'middle';
    g.fillText(`tick ${tick}${pveOf(tick) !== tick ? ` (pve ${pveOf(tick)})` : ''}  root ${s.player.at(s.offset + pveOf(tick)).frame}${crop ? `  crop ${crop.join(',')} x${zoom}` : ''}${s.masks.length ? `  mask ${s.masks.map((m) => m.join(',')).join(';')}` : ''}   pve | Flash Player | difference`, 4, y + label / 2);
  }
  return c.toDataURL('image/png');
}
