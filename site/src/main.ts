// The web player, laid out as the movie page of pve with the transport and keys of pve's player (app/site/player.ts):
// the movies of `movies/index.json` (tools/pages/pack.ts) in a list, the picked one in a monitor. A movie plays its
// frames to play (`playRange`). Its sound (sound.webm) is the clock; a silent movie runs on the page clock. The GPU
// renderer draws into a render target, and a full-screen pass copies it to the canvas as sRGB over black. The Canvas2D
// renderer draws on the CPU in a worker (softdraw.ts), and each frame that is done goes into a second canvas. Playback
// goes on meanwhile and shows the frames that the CPU gives.
// The drawing buffer has the stage aspect. Its size: RES "Screen" takes the device px of the picture area (CSS px times
// devicePixelRatio, again after each resize), a fixed height takes that many px. The GPU targets have FLASH_GRID x
// FLASH_GRID samples per px, so a size over the WebGL limit is made smaller (the title shows it).
// ?m=<name> opens a movie, &t=<seconds> starts it there, &mods=<id,id> turns on mods of the movie (mods/load.ts;
// the Mods menu, kept per movie). Keys (as pve's player): Space or K play/pause, Left/Right 5 s, J back 10 s,
// Home/End, 0-9 a tenth of the movie, PageUp/PageDown the movie before/after, Up/Down volume, M mute, L loop, < and >
// speed, F fullscreen, comma and period one frame back and on (they pause). Render video writes the movie to an MP4
// file (render.ts): Esc cancels it. A movie with surprises (mods/surprise.ts) takes clicks on the picture (surprises.ts).
// On a phone (data-layout="mobile", SoulWindow's layout switch) the page is one column. The taps, the fullscreen and the
// settings sheet of the player are SoulWindow's (attachPlayer).
import './style.css';
import * as THREE from 'three';
import { SOUND_FILE, type Matrix, type Rgba, type SwfDoc } from '../../src/format/doc';
import { FLASH_GRID, fitView } from '../../src/geom';
import { FSPass } from '../../src/gl';
import { GROUP_MARGIN, SwfGpuRenderer } from '../../src/gpu';
import { loadModMedia, loadSwfMovie, videoFrames, type SwfMedia } from '../../src/library';
import { frameAt } from '../../src/play';
import { SamePicture } from '../../src/same';
import { ScanAhead, ScanPool } from '../../src/scanpool';
import { loadMods, modsOf } from '../../mods/load';
import { click, isFound, type Surprises, type Target } from '../../mods/surprise';
import { INDEX_FILE, type MovieEntry } from '../../tools/pages/movies';
import { attachPlayer, formatTime, TRANSPORT_ICONS as ICON } from 'soulwindow/runtime';
import { timeSeek } from 'soulwindow/vanilla';
import { SoundClock } from './clock';
import { mountModsMenu } from './mods-menu';
import { playbackOf, type Playback } from './playback';
import { pickRenderFile, renderVideo } from './render';
import { SoftDraw, softWorkers, type SoftJob, type SoftPicture } from './softdraw';
import { sw, themeMenu } from './soulwindow';
import { mountSurprises } from './surprises';

const BG: Rgba = [0, 0, 0, 255];
/** Video frames decoded ahead of the shown one during playback. */
const VIDEO_AHEAD = 3;
/** The wait after the last resize before the renderer gets the new size (ms). */
const RESIZE_WAIT = 150;
/** A frame of the Canvas2D renderer that takes longer than this (ms) shows a note. */
const SOFT_WAIT = 300;
const SOFT_NOTE = 'Drawing on the CPU...';
/** Playback speeds (pve's player). The sound plays faster or slower with its pitch. */
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** The height of a render (px) when RES is Screen. */
const RENDER_RES = 1080;
const MOVIES = `${import.meta.env.BASE_URL}movies/`;
const STORE = 'swfkit.player.';

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// the choices of the page last over visits; in private mode they last until the page closes
const store = {
  get: (k: string) => { try { return localStorage.getItem(STORE + k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(STORE + k, v); } catch { /* private mode */ } },
};

function el<T extends HTMLElement>(id: string, type: new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof type)) throw new Error(`site: no #${id}`);
  return e;
}

const gpuCanvas = el('gpu', HTMLCanvasElement);
const c2d = el('c2d', HTMLCanvasElement);
const ctx2d = c2d.getContext('2d')!;
const viewBox = el('view', HTMLDivElement);
const frameBox = el('frame', HTMLDivElement);
const list = el('list', HTMLUListElement);
const filter = el('filter', HTMLInputElement);
const rendererSel = el('renderer', HTMLSelectElement);
const resSel = el('res', HTMLSelectElement);
const speedSel = el('speed', HTMLSelectElement);
const vol = el('vol', HTMLInputElement);
const autoNext = el('auto-next', HTMLInputElement);
const steadyLines = el('steady-lines', HTMLInputElement);
const btnStart = el('btn-start', HTMLButtonElement);
const btnPrev = el('btn-prev', HTMLButtonElement);
const btnPlay = el('btn-play', HTMLButtonElement);
const btnFrameBack = el('btn-frame-back', HTMLButtonElement);
const btnFrameFwd = el('btn-frame-fwd', HTMLButtonElement);
const btnNext = el('btn-next', HTMLButtonElement);
const btnLoop = el('btn-loop', HTMLButtonElement);
const btnMute = el('btn-mute', HTMLButtonElement);
const btnFull = el('btn-full', HTMLButtonElement);
const menuFull = el('menu-fullscreen', HTMLButtonElement);
const menuCopy = el('menu-copy', HTMLButtonElement);
const menuRender = el('menu-render', HTMLButtonElement);
const listBox = el('list-box', HTMLDivElement);
const controls = el('controls', HTMLDivElement);
const status = el('status', HTMLDivElement);
const info = el('info', HTMLElement);
const titleText = el('title', HTMLSpanElement);
const countText = el('count', HTMLSpanElement);
const resText = el('mon-res', HTMLElement);
const fpsText = el('mon-fps', HTMLSpanElement);
const msText = el('mon-ms', HTMLSpanElement);
const timeNow = el('time-now', HTMLSpanElement);
const timeTotal = el('time-total', HTMLSpanElement);
const frameNow = el('frame-now', HTMLElement);
const statText = el('stat', HTMLDivElement);

const gl = new THREE.WebGLRenderer({ canvas: gpuCanvas, antialias: false, alpha: false });
gl.setPixelRatio(1);
const glc = gl.getContext();
/** The largest GPU frame side in px: the sample targets and the group targets with their margins fit the WebGL limit. */
const GPU_MAX = Math.floor(Math.min(gl.capabilities.maxTextureSize, Number(glc.getParameter(glc.MAX_RENDERBUFFER_SIZE))) / FLASH_GRID) - 2 * GROUP_MARGIN;
const out = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
// the renderer writes linear colour with straight alpha; the canvas takes sRGB over black
const screen = new FSPass(/* glsl */ `
uniform sampler2D src;
void main() {
  vec4 c = texelFetch(src, ivec2(gl_FragCoord.xy), 0);
  vec3 l = clamp(c.rgb, 0.0, 1.0);
  vec3 s = mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l));
  fragColor = vec4(s * c.a, 1.0);
}`, { src: { value: out.texture } });

interface Open extends Playback {
  movie: MovieEntry;
  doc: SwfDoc;
  media: SwfMedia;
  view: Matrix;
  /** Frame px per stage twip times 20: frame px per stage px. */
  px: number;
  /** The drawing buffer in px. */
  w: number;
  h: number;
  gpu: SwfGpuRenderer | null;
  /** The scans ahead of playback for the GPU renderer. */
  ahead: ScanAhead | null;
  /** Knows the picture on the canvas (Canvas2D: the newest one that it was asked for). */
  same: SamePicture;
  soft: Soft | null;
  audio: HTMLAudioElement | null;
  /** Video streams with a decode under way. */
  decoding: Set<number>;
  secrets: Secrets | null;
}

/** The Canvas2D renderer of the open movie. */
interface Soft {
  draw: SoftDraw;
  /** The newest frame that it was asked for. A later tick with the same picture takes the place of its tick. */
  asked: { tick: number; done: boolean };
  /** The page time of the last frame on the canvas, and the time between two frames of playback (ms). */
  at: number;
  gap: number;
  /** It has shown a frame. Until then the canvas on screen is the one before it. */
  shown: boolean;
  /** The last frame failed, and the status says so. */
  failed: boolean;
  unsupported: string[];
}

/** The surprises of the open movie, the ticks of the clicks on them, and those that are found. */
interface Secrets { def: Surprises; clicks: Map<string, readonly number[]>; found: Set<string> }

let movies: MovieEntry[] = [];
let shown: MovieEntry[] = [];
let open: Open | null = null;
let loadSeq = 0;
let playing = false;
/** The time at `clockAt` (performance.now ms). Paused: the time. */
let clockT = 0, clockAt = 0;
/** The time of the playing sound, smooth between the steps of its `currentTime`. */
const soundClock = new SoundClock();
let lastTick = -1;
/** The tick on screen: the Canvas2D renderer shows a tick some time after `lastTick` has it. */
let shownTick = -1;
let looping = false;
let volume = 1, muted = false;
let speed = 1;
/** Smoothed time between two shown frames and CPU time of one frame (ms), as pve's player. */
let frameMs = 16.7, renderMs = 0, lastFrame = performance.now(), lastStats = 0;
/** The workers that scan the fills and lines of the ticks ahead (all movies). */
const pool = new ScanPool();
let shownPlaying: boolean | null = null;
/** The text of the time on the bar. */
let shownTime = '';
/** The picture area in device px. */
let areaW = 1, areaH = 1;
let resizeTimer = 0;
/** The render under way: its abort stops it. */
let rendering: AbortController | null = null;

const duration = () => (open ? open.movie.play.frames / open.movie.fps : 0);

/** The one sound element of the page, for every movie. iOS plays sound only from a tap, but an element that a tap has
 *  started may play again later: so Play next at end can start the sound of the next movie. */
const audioEl = new Audio();
audioEl.preload = 'auto';
audioEl.onended = () => { if (open?.audio === audioEl) ended(); };
/** iOS has no volume for a page (the volume is always 1, the buttons of the phone set it): no slider there. */
const canVolume = (() => { const a = new Audio(); a.volume = 0.5; return a.volume === 0.5; })();

// the Mods and Theme menus sit before the Fullscreen item at the right of the menu bar
const modsMenu = mountModsMenu(el('menu-right', HTMLDivElement), async (ids) => {
  const o = open;
  if (!o) return;
  store.set(`mods.${o.movie.name}`, ids.join(','));
  Object.assign(o, playbackOf(o.movie.name, o.doc, ids, o.secrets, steadyLines.checked));
  if (o.modded) await loadModMedia(`${MOVIES}${encodeURIComponent(o.movie.name)}/`, o.modded.doc, o.media);
  showMods(o);
  attachRenderer(o);
  draw(time(), !playing);
});
const surprises = mountSurprises({
  view: viewBox,
  bar: el('menu-right', HTMLDivElement),
  highlight: store.get('highlight') === 'on',
  onHighlight: (on) => {
    store.set('highlight', on ? 'on' : 'off');
    showSecrets();
  },
  onClick: clickSurprise,
  onSeek: (tick) => { if (open) setTime((tick - open.offset) / open.movie.fps); },
  onForget: () => {
    if (!open?.secrets) return;
    open.secrets.clicks.clear();
    open.secrets.found.clear();
    showStatus('');
    showClicks(open);
  },
});
{
  const right = el('menu-right', HTMLDivElement);
  right.append(themeMenu(), menuFull);
  // a phone has no room in the menu bar for Steady lines and Play next: there they are in the settings sheet of the player
  const boxes = [steadyLines, autoNext].map((b) => b.closest('label')!), sheet = frameBox.querySelector('.daw-player-more')!;
  const place = () => (sw.layout() === 'mobile' ? sheet.append(...boxes) : right.prepend(...boxes));
  place();
  sw.subscribe(place);
}

// a drag on the seek bar pauses the movie and plays it again after; the transport stays shown in fullscreen meanwhile
let resume = false;
const seek = timeSeek({
  id: 'seek',
  ariaLabel: 'Seek',
  onSeek: (t) => setTime(t),
  onScrubStart: () => {
    resume = playing;
    if (resume) setPlaying(false);
    controls.classList.add('is-active');
  },
  onScrubEnd: () => {
    controls.classList.remove('is-active');
    if (resume) setPlaying(true);
  },
});
controls.prepend(seek);
btnStart.innerHTML = ICON.start;
btnPrev.innerHTML = ICON.prev;
btnNext.innerHTML = ICON.next;
btnLoop.innerHTML = ICON.loop;
btnPlay.innerHTML = ICON.play;
btnFrameBack.innerHTML = ICON.frameBack;
btnFrameFwd.innerHTML = ICON.frameFwd;

// the choices that the page keeps
rendererSel.value = store.get('renderer') ?? 'gpu';
resSel.value = store.get('res') ?? '0';
autoNext.checked = store.get('autoNext') === 'on';
steadyLines.checked = store.get('steadyLines') !== 'off';
speedSel.innerHTML = SPEEDS.map((s) => `<option value="${s}"${s === 1 ? ' selected' : ''}>${s}\u00d7</option>`).join('');

function showStatus(msg: string, error = false) {
  status.textContent = msg;
  status.classList.toggle('error', error);
  status.hidden = !msg;
}

let noteTimer = 0;
/** Shows `msg` for `ms`. */
function notify(msg: string, ms: number) {
  showStatus(msg);
  clearTimeout(noteTimer);
  // a later message stays
  noteTimer = window.setTimeout(() => { if (status.textContent === msg) showStatus(''); }, ms);
}

function tags(m: MovieEntry): string {
  const t = [formatTime(m.play.frames / m.fps), `${m.fps} fps`, `${m.stage[0]}x${m.stage[1]}`];
  if (m.video) t.push('<span class="swf-tag-warn">video</span>');
  if (!m.sound) t.push('<span class="swf-tag-err">silent</span>');
  return t.join('<span>&middot;</span>');
}

function matches(m: MovieEntry, q: string): boolean {
  return q.split(/\s+/).filter(Boolean).every((w) => {
    if (w === 'video') return m.video;
    if (w === 'silent') return !m.sound;
    return `${m.name} ${m.title}`.toLowerCase().includes(w);
  });
}

function renderList() {
  const q = filter.value.trim().toLowerCase();
  shown = movies.filter((m) => matches(m, q));
  list.innerHTML = shown.map((m, i) => `<li class="swf-item" data-i="${i}"${open?.movie === m ? ' aria-current="true"' : ''}>
    <span class="swf-item-name" title="${esc(m.name)}">${esc(m.title)}</span>
    <span class="swf-item-meta">${tags(m)}</span></li>`).join('');
  countText.textContent = shown.length === movies.length ? `${movies.length} movies` : `${shown.length} of ${movies.length} movies`;
}

function renderInfo(o: Open) {
  const m = o.movie;
  const unsupported = (o.gpu ?? o.soft)?.unsupported ?? [];
  const rows: [string, string][] = [
    ['Folder', `movies/${m.name}/`],
    ['Stage', `${m.stage[0]} x ${m.stage[1]} px, ${m.fps} fps, ${m.frames} root frames`],
    ['Plays', `root frames ${m.play.from}..${m.play.to} (${m.play.frames} frames, ${formatTime(m.play.frames / m.fps)})`],
    ['Sound', m.sound ? 'sound.webm (streams and event sounds, mixed)' : 'none'],
    ['Video', m.video ? 'embedded video' : 'none'],
    ['Not drawn', unsupported.length ? unsupported.join(', ') : 'nothing'],
    ['Mods', o.mods.length ? modsOf(m.name).mods.filter((d) => o.mods.includes(d.id)).map((d) => d.title).join(' + ') : `none${modsOf(m.name).mods.length ? ' (Original)' : ''}`],
    ['About', 'swfkit draws each frame from the shapes, texts and bitmaps of the movie, as Adobe Flash Player draws them. No ActionScript runs and no Flash Player code is used'],
  ];
  info.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
}

function close() {
  if (!open) return;
  open.audio?.pause();
  open.audio?.removeAttribute('src');
  open.gpu?.dispose();
  dropSoft(open);
  open.ahead = null;
  for (const v of open.media.videos.values()) v.dispose();
  surprises.show([], open.stage);
  open = null;
  showSecrets();
}

/** The drawing buffer of a stage `sw` x `sh` px: [w, h, asked w, asked h]. The GPU renderer gets at most GPU_MAX a side. */
function bufferSize(sw: number, sh: number, gpu: boolean, res = Number(resSel.value)): [number, number, number, number] {
  const s = res > 0 ? res / sh : Math.min(areaW / sw, areaH / sh);
  const aw = Math.max(1, Math.round(sw * s)), ah = Math.max(1, Math.round(sh * s));
  const k = gpu ? Math.min(1, GPU_MAX / aw, GPU_MAX / ah) : 1;
  return [Math.max(1, Math.floor(aw * k)), Math.max(1, Math.floor(ah * k)), aw, ah];
}

/** Ends the Canvas2D renderer of `o`, also in the middle of a frame. */
function dropSoft(o: Open) {
  o.soft?.draw.dispose();
  o.soft = null;
  endSoftNote();
}

/** Makes the renderer that the renderer select names at the size of `bufferSize`, and shows its canvas (that of the
 *  Canvas2D renderer comes with its first frame). A render takes RENDER_RES for RES Screen and an even size (the video
 *  encoders need it). */
function attachRenderer(o: Open, render = false) {
  o.gpu?.dispose();
  o.gpu = null;
  o.ahead = null;
  dropSoft(o);
  o.same.reset();
  const useGpu = rendererSel.value === 'gpu';
  const [bw, bh, aw, ah] = bufferSize(o.stage.width / 20, o.stage.height / 20, useGpu, render ? Number(resSel.value) || RENDER_RES : undefined);
  const w = render ? Math.max(2, bw & ~1) : bw, h = render ? Math.max(2, bh & ~1) : bh;
  // 0: the movie is new, and the canvas has the picture of another one
  const first = o.px === 0;
  o.w = w;
  o.h = h;
  o.view = fitView(o.stage, w, h);
  o.px = o.view.a * 20;
  if (useGpu) {
    gl.setSize(w, h, false);
    out.setSize(w, h);
    o.gpu = new SwfGpuRenderer(gl, o.player, o.media, w, h);
    o.gpu.warm();
    // its own players run half a second ahead (as the perf page)
    o.ahead = new ScanAhead(() => playbackOf(o.movie.name, o.doc, o.mods, o.secrets, steadyLines.checked).player, pool, Math.max(6, Math.round(o.movie.fps * 0.5)));
  } else {
    const draw = new SoftDraw({ name: o.movie.name, doc: o.doc, mods: o.mods, steady: steadyLines.checked }, o.media, o.media.videos.size ? 1 : softWorkers(w, h, navigator.hardwareConcurrency || 4));
    o.soft = { draw, asked: { tick: -1, done: true }, at: 0, gap: 0, shown: false, failed: false, unsupported: [] };
  }
  if (useGpu || first) {
    gpuCanvas.hidden = !useGpu;
    c2d.hidden = true;
  }
  // the phone layout gives the picture the stage aspect (SoulWindow's .daw-player)
  frameBox.style.setProperty('--sw-player-aspect', `${o.stage.width} / ${o.stage.height}`);
  resText.textContent = w === aw ? `[${w}\u00d7${h}]` : `[${w}\u00d7${h} \u00b7 GPU limit, asked ${aw}\u00d7${ah}]`;
  lastTick = -1;
  renderInfo(o);
}

/** Sets volume, mute and speed on the sound of the open movie, and shows them. */
function applyAudio() {
  const a = open?.audio;
  if (a) {
    a.volume = volume;
    a.muted = muted;
    a.playbackRate = speed;
    // as pve's player: the pitch goes with the speed
    a.preservesPitch = false;
  }
  vol.value = String(muted ? 0 : volume);
  const off = muted || volume === 0;
  btnMute.innerHTML = off ? ICON.mute : ICON.vol;
  btnMute.classList.toggle('daw-on', off);
  btnMute.setAttribute('aria-label', off ? 'Unmute' : 'Mute');
  const silent = !!open && !open.audio;
  btnMute.disabled = silent;
  vol.disabled = silent;
  vol.hidden = !canVolume;
}

/** Shows the mods of the open movie in the menu and the URL. */
function showMods(o: Open) {
  history.replaceState(null, '', `?m=${encodeURIComponent(o.movie.name)}${o.mods.length ? `&mods=${o.mods.join(',')}` : ''}`);
  modsMenu.set(modsOf(o.movie.name).mods, o.mods);
}

/** Opens movie `m` at `startAt` s with the mods `ids` (default: the mods kept for the movie). */
async function openMovie(m: MovieEntry, startAt = 0, ids?: string[]) {
  rendering?.abort();
  const seq = ++loadSeq;
  setPlaying(false);
  close();
  history.replaceState(null, '', `?m=${encodeURIComponent(m.name)}`);
  titleText.textContent = m.title;
  document.title = `${m.title} - swfkit player`;
  showStatus('Loading...');
  try {
    const url = `${MOVIES}${encodeURIComponent(m.name)}/`;
    const [{ doc, media }, { surprises: def }] = await Promise.all([loadSwfMovie(url), loadMods(m.name)]);
    if (seq !== loadSeq) { for (const v of media.videos.values()) v.dispose(); return; }
    const secrets: Secrets | null = def ? { def, clicks: new Map(), found: new Set() } : null;
    const pb = playbackOf(m.name, doc, ids ?? (store.get(`mods.${m.name}`) ?? '').split(',').filter(Boolean), secrets, steadyLines.checked);
    if (pb.modded) await loadModMedia(url, pb.modded.doc, media);
    const o: Open = {
      movie: m, doc, ...pb,
      media, view: fitView(doc.stage, 1, 1), px: 0, w: 1, h: 1, gpu: null, ahead: null, same: new SamePicture(), soft: null, audio: null, decoding: new Set(), secrets,
    };
    showMods(o);
    if (m.sound) {
      audioEl.src = `${url}${SOUND_FILE}`;
      o.audio = audioEl;
    }
    attachRenderer(o);
    open = o;
    applyAudio();
    renderList();
    seek.setSong(duration(), []);
    showSecrets();
    timeTotal.textContent = formatTime(duration());
    showStatus('');
    clockT = 0;
    setTime(startAt);
  } catch (e) {
    if (seq === loadSeq) showStatus(e instanceof Error ? e.message : String(e), true);
  }
}

/** The time of the movie at page time `now` (ms). */
function time(now = performance.now()): number {
  if (!open) return 0;
  if (!playing) return clockT;
  if (open.audio) return soundClock.read(open.audio.currentTime, now, speed);
  // the time of an animation frame can be before the start of the clock
  return clockT + (Math.max(0, now - clockAt) / 1000) * speed;
}

function setTime(t: number) {
  t = clamp(t, 0, duration());
  clockT = t;
  clockAt = performance.now();
  if (open?.audio) open.audio.currentTime = t;
  soundClock.reset();
  if (!playing) draw(t, true);
}

function setPlaying(on: boolean) {
  if (on && !open) return;
  if (on && time() >= duration() - 0.05) setTime(0);
  // the clock keeps the time it reached
  clockT = time();
  clockAt = performance.now();
  playing = on;
  soundClock.reset();
  if (open?.audio) {
    if (on) open.audio.play().catch((e: unknown) => showStatus(`Sound: ${String(e)}`, true));
    // the time stays that of the frame on screen: `currentTime` can be a step behind it
    else open.audio.pause();
  }
}

/** Pauses and shows the frame `d` frames after the one on screen, inside the frames to play. */
function stepFrame(d: number) {
  if (!open) return;
  setPlaying(false);
  const fps = open.movie.fps;
  setTime(clamp(frameAt(time(), fps) + d, 0, open.movie.play.frames - 1) / fps);
}

function setSpeed(s: number) {
  // the page clock keeps the time it reached at the old speed
  clockT = time();
  clockAt = performance.now();
  speed = s;
  speedSel.value = String(s);
  applyAudio();
}

function setVolume(v: number) {
  volume = clamp(v, 0, 1);
  muted = false;
  applyAudio();
}

/** The end of the movie: Loop plays it again, Play next at end opens the next movie, else it stops at the start (as pve's player). */
function ended() {
  if (!open) return;
  if (looping) {
    setTime(0);
    if (open.audio?.paused) void open.audio.play();
    return;
  }
  setPlaying(false);
  setTime(0);
  if (autoNext.checked) step(1);
}

/** Opens the movie `d` places after the open one in the shown list (it wraps). */
function step(d: number) {
  if (!shown.length) return;
  const cur = open?.movie;
  const i = cur ? shown.indexOf(cur) : -1;
  const next = shown[(i + d + shown.length) % shown.length]!;
  void openMovie(next).then(() => { if (autoNext.checked && d === 1) setPlaying(true); });
}

/** Decodes the video frames of tick `tick` and a few after it. A stream with a decode under way waits for it. */
function feedVideo(o: Open, tick: number, wait: boolean) {
  if (!o.media.videos.size) return Promise.resolve();
  const need = new Map<number, Set<number>>();
  const last = o.offset + o.movie.play.frames - 1;
  for (let k = tick; k <= Math.min(last, tick + (wait ? 0 : VIDEO_AHEAD)); k++) videoFrames(o.player.doc, o.player.at(k), need);
  return Promise.all([...need].map(async ([id, ns]) => {
    const v = o.media.videos.get(id);
    if (!v || (!wait && o.decoding.has(id))) return;
    o.decoding.add(id);
    try { await v.load([...ns]); } finally { o.decoding.delete(id); }
  }));
}

function draw(t: number, still: boolean) {
  const o = open;
  if (!o) return;
  const tick = o.offset + Math.min(frameAt(t, o.movie.fps), o.movie.play.frames - 1);
  if (still) {
    // a paused frame waits for its video frames, then draws once more
    void feedVideo(o, tick, true).then(() => { if (open === o && !playing) paint(o, tick); });
  } else void feedVideo(o, tick, false);
  const always = still || o.media.videos.size > 0;
  if (tick === lastTick && !always) return;
  paint(o, tick, always);
}

/** The view (twips to buffer px) and px (buffer px per stage px) of tick `tick`: a mod can crop or pan. */
function viewAt(o: Open, tick: number): { view: Matrix; px: number } {
  if (!o.modded) return { view: o.view, px: o.px };
  const view = fitView(o.modded.view(tick), o.w, o.h);
  return { view, px: view.a * 20 };
}

/** After the frame of `tick`: the scans of the ticks ahead (paused too, so playback starts with them in). */
function scanAhead(o: Open, tick: number) {
  if (o.gpu && o.ahead) o.ahead.run(o.gpu, tick, o.offset + o.movie.play.frames - 1, (t) => viewAt(o, t));
}

/** Shows `tick`. A tick with the picture that is on the canvas draws only when `always` is true. */
function paint(o: Open, tick: number, always = true) {
  if (o.soft) {
    if (playing && !o.media.videos.size) playSoft(o, o.soft, tick);
    else {
      o.soft.draw.stop();
      void paintSoft(o, o.soft, tick);
    }
    return;
  }
  const t0 = performance.now();
  const { view, px } = viewAt(o, tick);
  const repeat = o.same.next(o.player.at(tick), view, px) && !always;
  if (repeat) {
    // the canvas keeps its picture
  } else if (o.gpu) {
    o.gpu.begin(BG);
    o.gpu.draw(tick, view, px);
    o.gpu.end(out);
    screen.render(gl, null);
  }
  onScreen(o, tick);
  scanAhead(o, tick);
  renderMs = renderMs * 0.9 + (performance.now() - t0) * 0.1;
  lastTick = tick;
}

/** `tick` is on the canvas: its number and its surprises. */
function onScreen(o: Open, tick: number) {
  shownTick = tick;
  showTargets(o, tick);
  frameNow.textContent = `${tick - o.offset + 1} / ${o.movie.play.frames}`;
}

let softTimer = 0;
/** Shows SOFT_NOTE when the frame under way takes long and the user waits for it: it is the first one of the renderer,
 *  or the movie is paused. */
function startSoftNote(o: Open, s: Soft) {
  if (softTimer) return;
  softTimer = window.setTimeout(() => {
    softTimer = 0;
    if (open === o && o.soft === s && s.draw.busy && status.hidden && (!playing || !s.shown)) showStatus(SOFT_NOTE);
  }, SOFT_WAIT);
}

function endSoftNote() {
  clearTimeout(softTimer);
  softTimer = 0;
  if (status.textContent === SOFT_NOTE) showStatus('');
}

/** The frame of `tick` for the worker of the Canvas2D renderer. */
function softJob(o: Open, tick: number): SoftJob {
  const { view, px } = viewAt(o, tick);
  return { tick, w: o.w, h: o.h, view, px, clicks: o.secrets?.clicks ?? null, videos: videosAt(o, tick) };
}

/** Shows frame `p` of the Canvas2D renderer, the picture of `tick`. */
function showSoft(o: Open, s: Soft, p: SoftPicture, tick: number) {
  if (c2d.width !== p.w || c2d.height !== p.h) {
    c2d.width = p.w;
    c2d.height = p.h;
  }
  ctx2d.putImageData(new ImageData(p.data, p.w, p.h), 0, 0);
  gpuCanvas.hidden = true;
  c2d.hidden = false;
  if (s.failed) showStatus('');
  s.failed = false;
  s.shown = true;
  renderMs = p.ms;
  const now = performance.now();
  s.gap = playing && s.gap ? s.gap * 0.9 + (now - s.at) * 0.1 : p.ms;
  s.at = now;
  if (p.unsupported.length !== s.unsupported.length) {
    s.unsupported = p.unsupported;
    renderInfo(o);
  }
  onScreen(o, tick);
  if (playing || !s.draw.busy) endSoftNote();
}

function softFailed(o: Open, s: Soft, e: unknown) {
  if (o.soft !== s) return;
  endSoftNote();
  o.same.reset();
  s.failed = true;
  showStatus(`Canvas2D cannot draw this frame at ${o.w}\u00d7${o.h}: ${e instanceof Error ? e.message : String(e)}. Try a lower RES or the GPU renderer`, true);
}

/** Playback with the Canvas2D renderer is at `tick`: its workers make the frames after it, and the newest one that is
 *  ready and not after `tick` goes on the canvas. */
function playSoft(o: Open, s: Soft, tick: number) {
  lastTick = tick;
  // the next frame of a pause is drawn whatever was asked before
  o.same.reset();
  if (!s.shown) startSoftNote(o, s);
  const show = () => {
    if (open !== o || o.soft !== s || !playing) return;
    const p = s.draw.take(lastTick);
    if (p) showSoft(o, s, p.picture, p.tick);
  };
  s.draw.play({
    tick, end: o.offset + o.movie.play.frames - 1, fps: o.movie.fps * speed, job: (t) => softJob(o, t),
    ready: show, failed: (e) => softFailed(o, s, e),
  });
  show();
}

/** Asks the Canvas2D renderer for `tick` and shows it when it is done. A frame takes up to many seconds, so a tick with
 *  the picture that it was asked for last never draws again (but a video has frames of its own). */
async function paintSoft(o: Open, s: Soft, tick: number) {
  const { view, px } = viewAt(o, tick);
  lastTick = tick;
  if (o.same.next(o.player.at(tick), view, px) && !o.media.videos.size) {
    s.asked.tick = tick;
    if (s.asked.done) onScreen(o, tick);
    return;
  }
  const asked: Soft['asked'] = { tick, done: false };
  s.asked = asked;
  startSoftNote(o, s);
  try {
    const p = await s.draw.draw(() => softJob(o, tick), tick);
    if (!p || o.soft !== s) return;
    asked.done = true;
    showSoft(o, s, p, asked.tick);
  } catch (e) {
    softFailed(o, s, e);
  }
}

/** The decoded video frames that `tick` shows, for the worker of the Canvas2D renderer. */
function videosAt(o: Open, tick: number): [number, number, VideoFrame][] {
  if (!o.media.videos.size) return [];
  return [...videoFrames(o.player.doc, o.player.at(tick))].flatMap(([id, ns]) => [...ns].flatMap((n): [number, number, VideoFrame][] => {
    const f = o.media.videos.get(id)?.at(n);
    return f ? [[id, n, f.clone()]] : [];
  }));
}

/** Shows the places of the surprises on `tick` (a render of the video has none). */
function showTargets(o: Open, tick: number) {
  const s = o.secrets;
  if (!s) return;
  const some = !rendering && s.def.list.some((x) => tick >= x.from && tick <= x.to);
  surprises.show(some ? s.def.targets(o.player.doc, o.player.at(tick)) : [], o.modded ? o.modded.view(tick) : o.stage);
}

/** Shows the surprises of the open movie in the menu, and with the highlight on the seek bar (its steps are 0.1 s). */
function showSecrets() {
  const s = open?.secrets, fps = open?.movie.fps ?? 1, from = open?.offset ?? 0;
  surprises.set(s?.def.list ?? null, fps, s?.found ?? new Set(), !!s?.clicks.size);
  seek.setMarks(s && surprises.highlight ? s.def.list.map((x) => ({ value: Math.round(((x.from - from) / fps) * 10), title: x.title })) : []);
}

/** The clicks on the surprises changed: what was made ahead does not hold, and the frame on screen draws again. */
function showClicks(o: Open) {
  o.modded?.refresh();
  o.gpu?.dropRunsAhead();
  o.ahead?.refresh();
  o.soft?.draw.stop();
  if (lastTick >= 0) paint(o, lastTick);
  showSecrets();
}

/** A click on a surprise, on the tick on screen. */
function clickSurprise(target: Target) {
  const o = open, s = o?.secrets;
  if (!o || !s) return;
  click(s.clicks, target, shownTick);
  if (target.sound !== undefined) {
    const a = new Audio(`${MOVIES}${encodeURIComponent(o.movie.name)}/sounds/${target.sound}.mp3`);
    a.volume = volume;
    a.muted = muted;
    a.play().catch((e: unknown) => showStatus(`Sound: ${String(e)}`, true));
  }
  showClicks(o);
  if (s.found.has(target.surprise) || !isFound(target, s.def.targets(o.player.doc, o.player.at(shownTick)))) return;
  s.found.add(target.surprise);
  showSecrets();
  const n = s.def.list.length, all = s.found.size === n;
  notify(all ? s.def.reward : `Surprise ${s.found.size} of ${n}: ${s.def.list.find((x) => x.id === target.surprise)!.title}`, all ? 8000 : 2500);
}

function loop(now: number) {
  requestAnimationFrame(loop);
  frameMs = frameMs * 0.95 + (now - lastFrame) * 0.05;
  lastFrame = now;
  if (!open || rendering) return;
  const t = time(now);
  if (playing) {
    if (t >= duration() && (looping || !open.audio)) ended();
    else draw(t, false);
  } else if (lastTick >= 0) scanAhead(open, lastTick);
  if (shownPlaying !== playing) {
    shownPlaying = playing;
    // the Canvas2D renderer can leave out the frame of the pause in playback
    if (!playing && open.soft && lastTick >= 0) paint(open, lastTick);
    frame.setPlaying(playing);
    btnPlay.innerHTML = playing ? ICON.pause : ICON.play;
    btnPlay.classList.toggle('daw-on', playing);
    btnPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }
  // a new text makes the browser lay out the bar again, also when it is the same
  const at = formatTime(t);
  if (at !== shownTime) timeNow.textContent = shownTime = at;
  seek.setTime(t);
  if (now - lastStats < 500) return;
  lastStats = now;
  // the page draws faster than the worker of the Canvas2D renderer
  const fps = `${(1000 / (open.soft ? Math.max(frameMs, open.soft.gap) : frameMs)).toFixed(open.soft && open.soft.gap > 100 ? 1 : 0)} FPS`, ms = `${renderMs.toFixed(1)} ms`;
  fpsText.textContent = fps;
  msText.textContent = ms;
  // the group box title is not on the screen in fullscreen: the bar carries the same numbers
  statText.textContent = `${open.movie.title} \u00b7 ${open.w}\u00d7${open.h} \u00b7 ${fps} \u00b7 ${ms}${speed !== 1 ? ` \u00b7 ${speed}\u00d7` : ''}`;
}

/** Gives the renderer the size of the picture area, when RES is Screen and the size changed. */
function resize() {
  const o = open;
  if (!o || rendering) return;
  const [w, h] = bufferSize(o.stage.width / 20, o.stage.height / 20, !!o.gpu);
  if (w === o.w && h === o.h) return;
  attachRenderer(o);
  draw(time(), !playing);
}

new ResizeObserver(([e]) => {
  if (!e) return;
  const d = e.devicePixelContentBoxSize?.[0];
  areaW = d ? d.inlineSize : Math.round(e.contentRect.width * devicePixelRatio);
  areaH = d ? d.blockSize : Math.round(e.contentRect.height * devicePixelRatio);
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(resize, RESIZE_WAIT);
}).observe(viewBox);

// a click or a tap on the picture, fullscreen (it takes the frame: picture and transport) and the settings sheet of a phone
const frame = attachPlayer(frameBox, {
  fullButton: btnFull,
  onToggle: () => setPlaying(!playing),
  wide: () => !open || open.stage.width > open.stage.height,
});

// a click on a button must not move the keyboard focus: Space and the arrows belong to the player
for (const b of document.querySelectorAll('button')) b.addEventListener('mousedown', (e) => e.preventDefault());
list.addEventListener('click', (e) => {
  const li = e.target instanceof Element ? e.target.closest<HTMLElement>('.swf-item') : null;
  const m = li ? shown[Number(li.dataset.i)] : undefined;
  if (!m) return;
  void openMovie(m);
  // the phone layout has the list under the picture: the picture comes back into view
  if (sw.layout() === 'mobile') frameBox.closest('.swf-monitor')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
});
filter.addEventListener('input', renderList);
for (const [sel, key] of [[rendererSel, 'renderer'], [resSel, 'res']] as const) {
  sel.addEventListener('change', () => {
    store.set(key, sel.value);
    sel.blur();
    if (!open) return;
    attachRenderer(open);
    draw(time(), !playing);
  });
}
steadyLines.addEventListener('change', () => {
  store.set('steadyLines', steadyLines.checked ? 'on' : 'off');
  steadyLines.blur();
  if (!open) return;
  Object.assign(open, playbackOf(open.movie.name, open.doc, open.mods, open.secrets, steadyLines.checked));
  attachRenderer(open);
  draw(time(), !playing);
});
autoNext.addEventListener('change', () => {
  store.set('autoNext', autoNext.checked ? 'on' : 'off');
  autoNext.blur();
});
speedSel.addEventListener('change', () => {
  setSpeed(Number(speedSel.value));
  speedSel.blur();
});
vol.addEventListener('input', () => setVolume(Number(vol.value)));
vol.addEventListener('change', () => vol.blur());
btnMute.addEventListener('click', () => {
  muted = !muted;
  applyAudio();
});
btnLoop.addEventListener('click', () => {
  looping = !looping;
  btnLoop.classList.toggle('daw-on', looping);
  btnLoop.setAttribute('aria-pressed', String(looping));
});
btnPlay.addEventListener('click', () => setPlaying(!playing));
btnFrameBack.addEventListener('click', () => stepFrame(-1));
btnFrameFwd.addEventListener('click', () => stepFrame(1));
btnStart.addEventListener('click', () => setTime(0));
btnPrev.addEventListener('click', () => step(-1));
btnNext.addEventListener('click', () => step(1));
menuFull.addEventListener('click', frame.toggleFull);
menuCopy.addEventListener('click', () => void copyFrame());
menuRender.addEventListener('click', () => {
  if (rendering) rendering.abort();
  else void render();
});

/** Renders the open movie to an MP4 file, frame by frame, with the renderer, the RES and the mods that are on. The
 *  list, the transport and the menus are off until it ends. */
async function render() {
  const o = open;
  if (!o) return;
  const file = await pickRenderFile(`${o.movie.name}${o.mods.length ? `.${o.mods.join('-')}` : ''}.mp4`);
  if (!file || open !== o || rendering) return;
  const job = new AbortController();
  rendering = job;
  setPlaying(false);
  const at = time();
  const locked = [listBox, controls, ...[...el('menu-right', HTMLDivElement).children].filter((c) => c !== menuRender)];
  for (const e of locked) e.toggleAttribute('inert', true);
  const label = menuRender.innerHTML;
  menuRender.textContent = 'Cancel render (Esc)';
  attachRenderer(o, true);
  // a frame of the Canvas2D renderer can take long: a cancel does not wait for its end
  job.signal.addEventListener('abort', () => dropSoft(o));
  const frames = o.movie.play.frames, t0 = performance.now();
  try {
    await renderVideo({
      frames, fps: o.movie.fps, width: o.w, height: o.h,
      sound: o.movie.sound ? `${MOVIES}${encodeURIComponent(o.movie.name)}/${SOUND_FILE}` : null,
      frame: async (i) => {
        const tick = o.offset + i;
        await feedVideo(o, tick, true);
        job.signal.throwIfAborted();
        if (!o.soft) {
          paint(o, tick);
          return gpuCanvas;
        }
        // the other workers make the frames after it
        if (!o.media.videos.size) o.soft.draw.ahead({ tick, end: o.offset + frames - 1, fps: 0, job: (t) => softJob(o, t) });
        await paintSoft(o, o.soft, tick);
        job.signal.throwIfAborted();
        // the status has the reason
        if (o.soft?.failed) throw new Error(status.textContent ?? '');
        return c2d;
      },
      progress: (done) => {
        const left = ((performance.now() - t0) / done) * (frames - done) / 1000;
        showStatus(`Rendering ${o.w}\u00d7${o.h}: frame ${done} / ${frames}, ${formatTime(left)} left. Esc cancels`);
      },
      signal: job.signal,
    }, file);
    showStatus(`Rendered ${file.name} (${o.w}\u00d7${o.h}, ${formatTime((performance.now() - t0) / 1000)})`);
  } catch (e) {
    showStatus(job.signal.aborted ? 'Render cancelled' : `Render failed: ${e instanceof Error ? e.message : String(e)}`, !job.signal.aborted);
  } finally {
    rendering = null;
    for (const e of locked) e.toggleAttribute('inert', false);
    menuRender.innerHTML = label;
    if (open === o) {
      attachRenderer(o);
      setTime(at);
    }
  }
}

let copying = false;
/** Copies the frame on screen to the clipboard as a PNG, one copy at a time: each is a draw, a read of the whole canvas
 *  and a PNG, and copies that pile up stall the GPU. The WebGL canvas keeps no frame after it is shown (no preserved
 *  drawing buffer, as that costs time on each frame), so the GPU renderer draws the frame again and the canvas gives
 *  its image in the same task. */
async function copyFrame() {
  const o = open;
  if (copying || !o || lastTick < 0 || (o.soft && !o.soft.shown)) return;
  copying = true;
  try {
    if (o.gpu) paint(o, lastTick);
    const canvas = o.gpu ? gpuCanvas : c2d;
    const png = Promise.withResolvers<Blob>();
    canvas.toBlob((b) => (b ? png.resolve(b) : png.reject(new Error('the canvas gave no image'))), 'image/png');
    // no await before this: the browser takes a write only in the task of the key or the click
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png.promise })]);
    notify('Frame copied', 1200);
  } catch (e) {
    showStatus(`Copy failed: ${e instanceof Error ? e.message : String(e)}`, true);
  } finally {
    copying = false;
  }
}
// the keys of pve's player; PageUp/PageDown step through the movies (pve: the sections of the song)
document.addEventListener('keydown', (e) => {
  // a render takes no keys but Esc, which cancels it
  if (rendering) {
    if (e.key === 'Escape') rendering.abort();
    e.preventDefault();
    return;
  }
  // Ctrl+C copies the frame, unless the page has selected text; a held Ctrl+C copies it once
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'c' && !getSelection()?.toString()) {
    if (!e.repeat) void copyFrame();
    e.preventDefault();
    return;
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  // the control keeps its own keys
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  // the keys that switch something on and off act once while they are held
  if (e.repeat && [' ', 'k', 'm', 'f', 'l'].includes(k)) {
    e.preventDefault();
    return;
  }
  if (k === ' ' || k === 'k') setPlaying(!playing);
  else if (k === 'ArrowLeft') setTime(time() - 5);
  else if (k === 'ArrowRight') setTime(time() + 5);
  else if (k === 'j') setTime(time() - 10);
  else if (k === ',') stepFrame(-1);
  else if (k === '.') stepFrame(1);
  else if (k === 'PageUp') step(-1);
  else if (k === 'PageDown') step(1);
  else if (k === 'Home') setTime(0);
  else if (k === 'End') setTime(duration() - 0.5);
  else if (k === 'ArrowUp') setVolume(volume + 0.1);
  else if (k === 'ArrowDown') setVolume(volume - 0.1);
  else if (k === 'm') btnMute.click();
  else if (k === 'f') frame.toggleFull();
  else if (k === 'l') btnLoop.click();
  else if (k === '<' || k === '>') setSpeed(SPEEDS[clamp(SPEEDS.findIndex((s) => s === speed) + (k === '<' ? -1 : 1), 0, SPEEDS.length - 1)]!);
  else if (k >= '0' && k <= '9') setTime((Number(k) / 10) * duration());
  else return;
  e.preventDefault();
});

{
  const r = viewBox.getBoundingClientRect();
  areaW = Math.max(1, Math.round(r.width * devicePixelRatio));
  areaH = Math.max(1, Math.round(r.height * devicePixelRatio));
}
screen.warm(gl);
requestAnimationFrame(loop);
try {
  const res = await fetch(`${MOVIES}${INDEX_FILE}`);
  if (!res.ok) throw new Error(`No movie list at ${MOVIES}${INDEX_FILE} (HTTP ${res.status})`);
  movies = await res.json();
  renderList();
  const q = new URLSearchParams(location.search);
  const want = q.get('m');
  const first = movies.find((m) => m.name === want) ?? movies[0];
  const ids = q.get('mods');
  if (first) await openMovie(first, Math.max(0, parseFloat(q.get('t') ?? '') || 0), ids === null ? undefined : ids.split(',').filter(Boolean));
  else showStatus('The movie list is empty.');
} catch (e) {
  showStatus(e instanceof Error ? e.message : String(e), true);
}
