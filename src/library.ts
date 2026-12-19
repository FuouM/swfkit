// The symbols of a converted Flash movie as material for scene code. A scene loads the movie folder once, then draws
// any symbol alone: a sprite on any tick of its own timeline, a shape, a text, with its own matrix, colour transform,
// filters, blend mode and masks, in any order and at any time. The art is data too: shapes, morphs and glyphs can be
// changed from code (`shape()`, then `changed()`), copied (`copy()`) or made new (`define()`).
// Names: `video/swf/<movie>.names.json` of the project ({ "cirno_body": 517, ... }); the scene imports it and passes it
// here. AS3 class names of the movie are names too (the part after the last dot: `MainTimeline`, `A_78`).
import type * as THREE from 'three';
import { DOC_VERSION, halfFile, type ColorTransform, type DocCharacter, type Filter, type BlendMode, type Matrix, type MorphShape, type Rgba, type Shape, type SwfDoc } from './format/doc';
import { IDENTITY } from './format/reader';
import { IDENTITY_CX } from './geom';
import { SwfPlayer, type Instance } from './play';
import { SwfGpuRenderer } from './gpu';
import { readWebm, SwfVideoStream, type Webm } from './video';

/** The decoded media of a movie folder: bitmaps (straight alpha), the half-size decodes of JPEG bitmaps
 *  (`DocBitmap.half`) and embedded video streams, by character id. */
export interface SwfMedia { images: Map<number, CanvasImageSource>; halves?: Map<number, ImageBitmap>; videos: Map<number, SwfVideoStream> }

/** What a movie folder holds, decoded once: movie.json, its bitmaps and the data of its video streams. */
interface MovieData { doc: SwfDoc; images: Map<number, CanvasImageSource>; halves: Map<number, ImageBitmap>; webms: Map<number, Webm> }

async function fetchMovie(url: string): Promise<MovieData> {
  const res = await fetch(`${url}movie.json`);
  if (!res.ok) throw new Error(`swf: no movie at ${url}movie.json (write it with importSwf of swfkit/node/import)`);
  const doc = (await res.json()) as SwfDoc;
  if (doc.v !== DOC_VERSION) throw new Error(`swf: movie.json version ${doc.v} is not ${DOC_VERSION} (import the movie again)`);
  const data: MovieData = { doc, images: new Map(), halves: new Map(), webms: new Map() };
  await Promise.all(Object.values(doc.characters).map(async (c) => {
    if (c.kind !== 'bitmap' && c.kind !== 'video') return;
    const r = await fetch(`${url}${c.file}`);
    if (!r.ok) throw new Error(`swf: no ${c.kind} ${url}${c.file}`);
    if (c.kind === 'bitmap') {
      data.images.set(c.id, await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
      if (c.half) {
        const h = await fetch(`${url}${halfFile(c.id)}`);
        if (!h.ok) throw new Error(`swf: no bitmap ${url}${halfFile(c.id)}`);
        data.halves.set(c.id, await createImageBitmap(await h.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
      }
    } else data.webms.set(c.id, readWebm(new Uint8Array(await r.arrayBuffer())));
  }));
  return data;
}

/** The media of one user of a movie: the bitmaps of the movie, and video streams of its own (a stream holds the
 *  decoded frames that its user asked for). */
function mediaOf(d: MovieData): SwfMedia {
  const videos = new Map<number, SwfVideoStream>();
  for (const [id, webm] of d.webms) {
    const c = d.doc.characters[id];
    if (c?.kind === 'video') videos.set(id, new SwfVideoStream(c, webm, d.doc.fps));
  }
  return { images: d.images, halves: d.halves, videos };
}

/** Loads movie.json, its bitmaps and its video streams from a movie folder URL (with a trailing slash). The result
 *  is the caller's own: it can change the art of the doc. */
export async function loadSwfMovie(url: string): Promise<{ doc: SwfDoc; media: SwfMedia }> {
  const d = await fetchMovie(url);
  return { doc: d.doc, media: mediaOf(d) };
}

/** Loads any bitmap characters added by mods (`doc.characters`) that are not yet in `media.images`. */
export async function loadModMedia(url: string, doc: SwfDoc, media: SwfMedia): Promise<void> {
  await Promise.all(Object.values(doc.characters).map(async (c) => {
    if (c.kind !== 'bitmap' || media.images.has(c.id)) return;
    const r = await fetch(`${url}${c.file}`);
    if (!r.ok) throw new Error(`swf: no bitmap ${url}${c.file}`);
    media.images.set(c.id, await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  }));
}

const shared = new Map<string, { data: Promise<MovieData>; users: number }>();

/**
 * The movie of a folder URL for a user that does not change it. All users of one URL share the doc and the bitmaps
 * (and with the doc the meshes of the GPU renderer): a project with one clip per shot of a movie holds the movie once,
 * not once per clip. Each user has video streams of its own. Call `releaseSwfMovie(url)` once for each call.
 */
export async function shareSwfMovie(url: string): Promise<{ doc: SwfDoc; media: SwfMedia }> {
  let e = shared.get(url);
  if (!e) {
    e = { data: fetchMovie(url), users: 0 };
    shared.set(url, e);
  }
  e.users++;
  const d = await e.data;
  return { doc: d.doc, media: mediaOf(d) };
}

/** One user of `shareSwfMovie(url)` is done. The movie goes when its last user is done. */
export function releaseSwfMovie(url: string) {
  const e = shared.get(url);
  if (e && --e.users <= 0) shared.delete(url);
}

/** The video frames that the display list `inst` shows: frame numbers by video character (the place ratio). */
export function videoFrames(doc: SwfDoc, inst: Instance, out = new Map<number, Set<number>>()): Map<number, Set<number>> {
  for (const c of inst.children.values()) {
    const ch = doc.characters[c.char];
    if (ch?.kind === 'video') {
      const s = out.get(c.char) ?? new Set<number>();
      s.add(c.ratio);
      out.set(c.char, s);
    } else if (ch?.kind === 'sprite') videoFrames(doc, c, out);
  }
  return out;
}

/** A symbol: a name of the names file or the movie's classes, or a character id. */
export type SymbolRef = string | number;

/** Where a symbol draws, in stage px: position, scale, rotation (degrees) and skew (degrees, Flash's skew X). */
export interface Place { x?: number; y?: number; sx?: number; sy?: number; rot?: number; skew?: number }

/** The matrix (twips) of a place. Rotation turns clockwise on screen, as in Flash. */
export function placeMatrix(p: Place): Matrix {
  const sx = p.sx ?? 1, sy = p.sy ?? 1;
  const r = ((p.rot ?? 0) * Math.PI) / 180, k = ((p.skew ?? 0) * Math.PI) / 180;
  return { a: sx * Math.cos(r), b: sx * Math.sin(r), c: -sy * Math.sin(r + k), d: sy * Math.cos(r + k), tx: (p.x ?? 0) * 20, ty: (p.y ?? 0) * 20 };
}

/** One object of a display list that a scene builds. */
export interface Layer {
  sym: SymbolRef;
  /** Draw order (higher on top) and the depth that a mask names. Default: the index in the list + 1. */
  depth?: number;
  /** A place (stage px) or a matrix (twips). Default: the stage origin. */
  at?: Place | Matrix;
  cx?: ColorTransform;
  /** 0..1, multiplies the colour transform's alpha. */
  alpha?: number;
  /** Morph shapes: 0..1 from the start to the end shape. */
  ratio?: number;
  filters?: Filter[];
  blend?: BlendMode;
  /** This layer masks the depths above it up to `mask`. */
  mask?: number;
  /** Sprites: the tick of the sprite's own timeline (default 0). The sprite plays as Flash plays it (its stop() and loops). */
  tick?: number;
}

export class SwfLibrary {
  /** Draws the layers: `draw` goes between its `begin` and `end` (see gpu.ts). */
  readonly renderer: SwfGpuRenderer;
  private names = new Map<string, number>();
  private clips = new Map<number, SwfPlayer>();
  private next: number;

  /** `gl`: the engine renderer; `w` x `h`: the device px of the frame. */
  constructor(gl: THREE.WebGLRenderer, w: number, h: number, readonly doc: SwfDoc, readonly media: SwfMedia, names: Record<string, number> = {}) {
    this.renderer = new SwfGpuRenderer(gl, new SwfPlayer(doc), media, w, h);
    this.renderer.warm();
    for (const [id, cls] of Object.entries(doc.symbols)) this.names.set(cls.slice(cls.lastIndexOf('.') + 1), Number(id));
    for (const [name, id] of Object.entries(names)) {
      if (!doc.characters[id]) throw new Error(`swf names: ${name} = ${id} is not a character of the movie`);
      this.names.set(name, id);
    }
    this.next = Math.max(65536, ...Object.keys(doc.characters).map(Number)) + 1;
  }

  static async load(gl: THREE.WebGLRenderer, w: number, h: number, url: string, names: Record<string, number> = {}): Promise<SwfLibrary> {
    const { doc, media } = await loadSwfMovie(url);
    return new SwfLibrary(gl, w, h, doc, media, names);
  }

  /** Decodes the video frames that `layers` show (await it in the scene's `prepare`). */
  async prepare(layers: Layer[]): Promise<void> {
    if (!this.media.videos.size) return;
    await Promise.all([...videoFrames(this.doc, this.build(layers))].map(([id, ns]) => this.media.videos.get(id)?.load([...ns])));
  }

  dispose() {
    this.renderer.dispose();
    for (const v of this.media.videos.values()) v.dispose();
  }

  /** The character id of a symbol. Throws on an unknown name or id. */
  id(ref: SymbolRef): number {
    const id = typeof ref === 'number' ? ref : this.names.get(ref);
    if (id === undefined || !this.doc.characters[id]) throw new Error(`swf: no symbol ${JSON.stringify(ref)}`);
    return id;
  }

  char(ref: SymbolRef): DocCharacter {
    return this.doc.characters[this.id(ref)]!;
  }

  /** The editable data of a shape or morph. Call `changed()` after an edit. */
  shape(ref: SymbolRef): Shape | MorphShape {
    const c = this.char(ref);
    if (c.kind !== 'shape' && c.kind !== 'morph') throw new Error(`swf: symbol ${JSON.stringify(ref)} is a ${c.kind}, not a shape`);
    return c;
  }

  /** Tells the renderer that the data of a symbol changed (shape paths, fonts' glyphs). */
  changed(ref: SymbolRef) {
    this.renderer.invalidate(this.id(ref));
  }

  /** Adds a character (a shape built by code, a sprite with its own timeline...) and returns its new id. */
  define(c: DocCharacter, name?: string): number {
    const id = this.next++;
    this.doc.characters[id] = { ...c, id } as DocCharacter;
    if (name) this.names.set(name, id);
    return id;
  }

  /** A deep copy of a symbol under a new id, to change it without changing the other uses. */
  copy(ref: SymbolRef, name?: string): number {
    return this.define(structuredClone(this.char(ref)), name);
  }

  /**
   * Moves every point of a shape or morph (anchors and curve controls, twips in the symbol's own space) through `fn`,
   * then updates its bounds and the renderer's cache. `fn(x, y, end)` gets `end` true for the end shape of a morph.
   */
  warp(ref: SymbolRef, fn: (x: number, y: number, end: boolean) => [number, number]) {
    const s = this.shape(ref);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const move = (d: number[], end: boolean) => {
      for (let k = 0; k < d.length;) {
        const n = d[k] === 2 ? 2 : 1;
        for (let j = 0; j < n; j++) {
          const at = k + 1 + j * 2;
          const [x, y] = fn(d[at]!, d[at + 1]!, end);
          d[at] = x; d[at + 1] = y;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        k += 1 + n * 2;
      }
    };
    for (const p of s.paths) {
      move(p.path, false);
      if (s.kind === 'morph') move((p as MorphShape['paths'][number]).end, true);
    }
    if (x0 <= x1) {
      const w = Math.max(0, ...s.lines.map((l) => ('start' in l ? Math.max(l.start.width, l.end.width) : l.width) / 2));
      const b = { xmin: x0 - w, xmax: x1 + w, ymin: y0 - w, ymax: y1 + w };
      if (s.kind === 'shape') s.bounds = b;
      else { s.startBounds = b; s.endBounds = b; }
    }
    this.renderer.invalidate(s.id);
  }

  /** Replaces colour `from` by `to` (alpha stays) in the fills, gradients, lines and texts of the symbols (default: all). */
  recolor(from: Rgba, to: Rgba, refs?: SymbolRef[]) {
    const ids = refs ? refs.map((r) => this.id(r)) : Object.keys(this.doc.characters).map(Number);
    const swap = (c: Rgba) => { if (c[0] === from[0] && c[1] === from[1] && c[2] === from[2]) { c[0] = to[0]; c[1] = to[1]; c[2] = to[2]; } };
    for (const id of ids) {
      const c = this.doc.characters[id]!;
      const fills = c.kind === 'shape' ? c.fills : c.kind === 'morph' ? c.fills.flatMap((f) => [f.start, f.end]) : [];
      for (const f of fills) {
        if (f.type === 'solid') swap(f.color);
        else if (f.type !== 'bitmap') for (const s of f.stops) swap(s.color);
      }
      if (c.kind === 'shape') for (const l of c.lines) swap(l.color);
      if (c.kind === 'morph') for (const l of c.lines) { swap(l.start.color); swap(l.end.color); }
      if (c.kind === 'text') for (const r of c.runs) swap(r.color);
    }
  }

  /** Sprite `ref` on `tick` of its own timeline. Shared: do not change it. */
  clip(ref: SymbolRef, tick: number): Instance {
    const id = this.id(ref);
    let p = this.clips.get(id);
    if (!p) { p = new SwfPlayer(this.doc, 0, 0, id); this.clips.set(id, p); }
    return p.at(tick);
  }

  /** The display list of `layers` as an instance tree (what `draw` draws). */
  build(layers: Layer[]): Instance {
    const root: Instance = { char: -1, depth: 0, matrix: IDENTITY, ratio: 0, visible: true, key: '', frame: 0, playing: false, children: new Map() };
    layers.forEach((l, i) => {
      const id = this.id(l.sym);
      const depth = l.depth ?? i + 1;
      const at = l.at ?? {};
      const matrix = 'a' in at ? at : placeMatrix(at);
      let cx = l.cx;
      if (l.alpha !== undefined) cx = { ...(cx ?? IDENTITY_CX), am: (cx?.am ?? 1) * l.alpha };
      const clip = this.doc.characters[id]!.kind === 'sprite' ? this.clip(id, l.tick ?? 0) : null;
      root.children.set(depth, {
        char: id, depth, matrix, cx, ratio: Math.round((l.ratio ?? 0) * 65535), clip: l.mask, filters: l.filters, blend: l.blend,
        visible: true, key: `layer:${i}`, frame: clip?.frame ?? 0, playing: clip?.playing ?? false, children: clip?.children ?? new Map(),
      });
    });
    return root;
  }

  /** Draws `layers` into the renderer's frame (between `renderer.begin` and `renderer.end`). `view` maps twips to
   *  device px; `px` is device px per stage px (filter sizes). */
  draw(layers: Layer[], view: Matrix, px: number) {
    this.renderer.drawList(this.build(layers), view, px);
  }
}
