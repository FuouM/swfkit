// A whole SWF movie read as data: the dictionary of characters, the root timeline, sound and the static script summary.
import { backgroundOf, DEFAULT_LIMITS, readSwf, readTags, type Limits } from './file.ts';
import { countTag, TAG, tagName, type Tag } from './tags.ts';
import { Reader, SwfError, type Rgba } from './reader.ts';
import { readMorph, readShape, type FillStyle, type MorphShape, type Shape } from './shape.ts';
import { bitmapOpaque, readBits, readJpeg, readLossless, type Bitmap } from './bitmap.ts';
import { readCsmTextSettings, readEditText, readFont, readFont1, readFontAlignZones, readFontInfo, readText, type EditText, type Font, type StaticText } from './text.ts';
import {
  buttonActions, INPUT_EVENTS, readButton1, readButton2, readSound, readTimeline,
  type Button, type EventSound, type SoundStream, type Sprite, type Timeline, type TimelineRead,
} from './timeline.ts';
import { readVideoFrame, readVideoStream, type VideoStream } from './video.ts';
import { readAbc, type AbcSummary, type FrameScript } from './abc.ts';
import { readActions, scriptNames, type ScriptNames } from './as2.ts';
import type { Motion, Projection } from './motion.ts';
import { bitmapFile, DOC_VERSION, STREAM_FILE, videoFile, type DocCharacter, type SwfDoc } from './doc.ts';

export type Character = Shape | MorphShape | Font | StaticText | EditText | Bitmap | Sprite | Button | EventSound | VideoStream;

export interface Movie {
  version: number;
  /** Stage in twips (1/20 px). */
  stage: { x: number; y: number; width: number; height: number };
  fps: number;
  /** Frames that the header claims. */
  frameCount: number;
  background: Rgba;
  characters: Map<number, Character>;
  root: Timeline;
  stream?: SoundStream;
  /** The streamed sound of sprites, by sprite id. */
  streams: Map<number, SoundStream>;
  /** SymbolClass: character id to AS3 class name (0 = the root). */
  symbols: Map<number, string>;
  scripts: AbcSummary[];
  /** AS1/AS2 frame actions per timeline (0 = the root), read statically. */
  actions: Map<number, FrameScript[]>;
  /** Tags that swfkit reads but does not use, and tags it does not know, with counts. */
  skipped: Record<string, number>;
  warnings: string[];
}

/** Tags that only carry authoring or player data. */
const QUIET: Record<number, true> = {
  [TAG.FileAttributes]: true, [TAG.Metadata]: true, [TAG.ProductInfo]: true, [TAG.DebugID]: true, [TAG.EnableDebugger]: true,
  [TAG.EnableDebugger2]: true, [TAG.ScriptLimits]: true, [TAG.Protect]: true,
  [TAG.DefineFontName]: true, [TAG.SetBackgroundColor]: true, [TAG.JPEGTables]: true,
  [TAG.ExportAssets]: true,
};

/** What the tag readers of `readMovie` fill. */
interface MovieRead {
  version: number;
  limits: Limits;
  /** The tags of the whole file so far, for `Limits.maxTags`. */
  count: { n: number };
  /** JPEGTables: the shared tables of DefineBits. */
  tables: Uint8Array | undefined;
  characters: Map<number, Character>;
  symbols: Map<number, string>;
  scripts: AbcSummary[];
  streams: Map<number, SoundStream>;
  /** AS1/AS2: the frame actions per timeline as bytes. */
  raw: Map<number, TimelineRead['actions']>;
  /** AS1/AS2: the names that the code of the movie can write. */
  names: ScriptNames;
  skipped: Record<string, number>;
  warnings: string[];
}

/** Reads a SWF file. Throws SwfError when the container is broken; a broken definition becomes a warning. */
export function readMovie(file: Uint8Array, limits: Limits = DEFAULT_LIMITS): Movie {
  const swf = readSwf(file, limits);
  const h = swf.header;
  const m: MovieRead = {
    version: h.version, limits, count: { n: swf.tags.length }, tables: swf.tags.find((t) => t.code === TAG.JPEGTables)?.body,
    characters: new Map(), symbols: new Map(), scripts: [], streams: new Map(), raw: new Map(),
    names: { frame: new Set(), input: new Set() }, skipped: {}, warnings: [],
  };
  const control: Tag[] = [];
  for (const t of swf.tags) {
    try {
      if (!readDefinition(m, t)) control.push(t);
    } catch (e) {
      if (!(e instanceof SwfError)) throw e;
      m.warnings.push(`${tagName(t.code)} at byte ${t.offset}: ${e.message}`);
    }
  }
  const root = readTimeline(control, h.version);
  for (const [k, v] of Object.entries(root.skipped)) countTag(m.skipped, k, v);
  scan(m, 0, root);
  const unset = unsetVariables(m.characters, root.timeline, m.names);
  const actions = new Map<number, FrameScript[]>();
  for (const [id, list] of m.raw) actions.set(id, list.map((a) => readActions(a.body, a.frame, unset)));
  if (root.timeline.frames.length !== h.frames) m.warnings.push(`header claims ${h.frames} frames, the root timeline has ${root.timeline.frames.length}`);
  if (m.characters.has(0)) moveCharacterZero(m.characters, root.timeline, m.streams, m.symbols);
  return {
    version: h.version,
    stage: { x: h.stage.xmin, y: h.stage.ymin, width: h.stage.xmax - h.stage.xmin, height: h.stage.ymax - h.stage.ymin },
    fps: h.fps,
    frameCount: h.frames,
    background: backgroundOf(swf.tags),
    characters: m.characters,
    root: root.timeline,
    stream: root.stream,
    streams: m.streams,
    symbols: m.symbols,
    scripts: m.scripts,
    actions,
    skipped: m.skipped,
    warnings: m.warnings,
  };
}

function add(m: MovieRead, c: Character): void {
  if (m.characters.has(c.id)) m.warnings.push(`character ${c.id} is defined twice: the first definition stays`);
  else m.characters.set(c.id, c);
}

/** VideoFrame: a frame of a stream defined before it. */
function videoFrame(m: MovieRead, t: Tag): void {
  const f = readVideoFrame(t.body);
  const v = m.characters.get(f.stream);
  if (v?.kind !== 'video') { m.warnings.push(`VideoFrame at byte ${t.offset}: no video stream ${f.stream}`); return; }
  v.data.set(f.frame, f.data);
}

/** Keeps the AS1/AS2 frame actions of timeline `id` and collects the names that its code writes. */
function scan(m: MovieRead, id: number, tl: TimelineRead): void {
  for (const a of tl.actions) scriptNames(a.body, false, m.names);
  for (const e of tl.events) scriptNames(e.body, (e.events & INPUT_EVENTS) !== 0, m.names);
  if (tl.actions.length) m.raw.set(id, tl.actions);
}

/** Reads tag `t` of the root tag list into `m`. Returns false for a control tag: the root timeline reads it. */
function readDefinition(m: MovieRead, t: Tag): boolean {
  switch (t.code) {
    case TAG.DefineShape: add(m, readShape(t.body, 1)); break;
    case TAG.DefineShape2: add(m, readShape(t.body, 2)); break;
    case TAG.DefineShape3: add(m, readShape(t.body, 3)); break;
    case TAG.DefineShape4: add(m, readShape(t.body, 4)); break;
    case TAG.DefineMorphShape: add(m, readMorph(t.body, 1)); break;
    case TAG.DefineMorphShape2: add(m, readMorph(t.body, 2)); break;
    case TAG.DefineBits: add(m, readBits(t.body, m.tables)); break;
    case TAG.DefineBitsJPEG2: add(m, readJpeg(t.body, 2)); break;
    case TAG.DefineBitsJPEG3: add(m, readJpeg(t.body, 3)); break;
    case TAG.DefineBitsJPEG4: add(m, readJpeg(t.body, 4)); break;
    case TAG.DefineBitsLossless: add(m, readLossless(t.body, 1)); break;
    case TAG.DefineBitsLossless2: add(m, readLossless(t.body, 2)); break;
    case TAG.DefineFont: add(m, readFont1(t.body)); break;
    case TAG.DefineFont2: add(m, readFont(t.body, 2)); break;
    case TAG.DefineFont3: add(m, readFont(t.body, 3)); break;
    case TAG.DefineFontInfo: case TAG.DefineFontInfo2: {
      const id = new Reader(t.body).u16();
      const f = m.characters.get(id);
      if (f?.kind !== 'font') { m.warnings.push(`${tagName(t.code)}: no font ${id}`); break; }
      const info = readFontInfo(t.body, t.code === TAG.DefineFontInfo2 ? 2 : 1, f.glyphs.length);
      Object.assign(f, { name: info.name, bold: info.bold, italic: info.italic, codes: info.codes });
      break;
    }
    case TAG.DefineText: add(m, readText(t.body, 1)); break;
    case TAG.DefineText2: add(m, readText(t.body, 2)); break;
    case TAG.DefineEditText: add(m, readEditText(t.body)); break;
    case TAG.CSMTextSettings: {
      const { id, csm } = readCsmTextSettings(t.body);
      const x = m.characters.get(id);
      if (x?.kind === 'text') { if (csm) x.csm = csm; }
      else if (x?.kind !== 'edittext') m.warnings.push(`CSMTextSettings: no text ${id}`);
      break;
    }
    case TAG.DefineFontAlignZones: {
      const { id, hint, zones } = readFontAlignZones(t.body);
      const f = m.characters.get(id);
      if (f?.kind === 'font') { f.csmHint = hint; f.zones = zones; }
      else m.warnings.push(`DefineFontAlignZones: no font ${id}`);
      break;
    }
    case TAG.DefineButton: add(m, readButton1(t.body)); for (const b of buttonActions(t.body, false)) scriptNames(b, true, m.names); break;
    case TAG.DefineButton2: add(m, readButton2(t.body)); for (const b of buttonActions(t.body, true)) scriptNames(b, true, m.names); break;
    case TAG.DefineButtonCxform: {
      const r = new Reader(t.body);
      const b = m.characters.get(r.u16());
      if (b?.kind !== 'button') { m.warnings.push('DefineButtonCxform: no button'); break; }
      const cx = r.cxform(false);
      for (const rec of b.records) rec.cx = cx;
      break;
    }
    case TAG.DefineSound: add(m, readSound(t.body)); break;
    case TAG.DefineVideoStream: add(m, readVideoStream(t.body)); break;
    case TAG.VideoFrame: videoFrame(m, t); break;
    case TAG.DefineSprite: readSprite(m, t.body); break;
    case TAG.SymbolClass: {
      const r = new Reader(t.body);
      const n = r.u16();
      for (let i = 0; i < n; i++) { const id = r.u16(); m.symbols.set(id, r.string()); }
      break;
    }
    case TAG.DoABC: m.scripts.push(readAbc(t.body)); break;
    // the scenes and frame labels of the root: swfkit does not use them, and does not count the tag in `skipped`
    case TAG.DefineSceneAndFrameLabelData: break;
    case TAG.DoInitAction:
      // the code of a class: it runs with a frame. The tag starts with the id of its sprite.
      scriptNames(t.body.subarray(2), false, m.names);
      countTag(m.skipped, tagName(t.code));
      break;
    default:
      if (!isDefinition(t.code) && !QUIET[t.code]) return false;
      countTag(m.skipped, tagName(t.code));
  }
  return true;
}

/** DefineSprite: its timeline and the VideoFrame tags in it. Other definition tags inside a sprite are left out. */
function readSprite(m: MovieRead, body: Uint8Array): void {
  const r = new Reader(body);
  const id = r.u16();
  r.u16(); // frame count: the ShowFrame tags count
  const inner = readTags(body, r.pos, body.length, m.limits, m.count);
  for (const x of inner) if (x.code === TAG.VideoFrame) videoFrame(m, x);
  const defs = inner.filter((x) => x.code !== TAG.End && x.code !== TAG.VideoFrame && isDefinition(x.code));
  if (defs.length) m.warnings.push(`sprite ${id}: ${defs.length} definition tags inside a sprite are left out`);
  const tl = readTimeline(inner.filter((x) => !isDefinition(x.code)), m.version);
  for (const [k, v] of Object.entries(tl.skipped)) countTag(m.skipped, `sprite:${k}`, v);
  if (tl.stream?.data.length) m.streams.set(id, tl.stream);
  scan(m, id, tl);
  add(m, { kind: 'sprite', id, timeline: tl.timeline });
}

/**
 * The variables that only the code of a mouse or key event writes: they are undefined while the movie plays alone.
 * Not such a variable: a name that starts with "_" (a property), the name of an object on a timeline, the variable
 * of a text field.
 */
function unsetVariables(characters: Map<number, Character>, root: Timeline, names: ScriptNames): Set<string> {
  const taken = new Set<string>();
  for (const c of characters.values()) {
    if (c.kind === 'edittext') taken.add(c.variable.split(/[.:/]/).pop()!);
    if (c.kind === 'sprite') for (const f of c.timeline.frames) for (const o of f.ops) if (o.op === 'place' && o.name) taken.add(o.name);
  }
  for (const f of root.frames) for (const o of f.ops) if (o.op === 'place' && o.name) taken.add(o.name);
  return new Set([...names.input].filter((n) => !names.frame.has(n) && !n.startsWith('_') && !taken.has(n)));
}

/**
 * Gives character 0 a free id: swfkit uses id 0 for the root, and Flash allows a character 0 (a video stream of a
 * video-only movie often has it). Every reference moves with it: places, button records, text and edit text fonts,
 * bitmap fills, started sounds, the sprite streams and the class names.
 */
function moveCharacterZero(characters: Map<number, Character>, root: Timeline, streams: Map<number, SoundStream>, symbols: Map<number, string>) {
  const to = Math.max(...characters.keys()) + 1;
  const c = characters.get(0)!;
  characters.delete(0);
  c.id = to;
  characters.set(to, c);
  const id = (n: number) => (n === 0 ? to : n);
  const timeline = (tl: Timeline) => {
    for (const f of tl.frames) {
      for (const o of f.ops) if (o.op === 'place' && o.char !== undefined) o.char = id(o.char);
      for (const s of f.sounds ?? []) s.sound = id(s.sound);
    }
  };
  timeline(root);
  const fill = (f: FillStyle) => { if (f.type === 'bitmap') f.bitmap = id(f.bitmap); };
  for (const x of characters.values()) {
    if (x.kind === 'sprite') timeline(x.timeline);
    else if (x.kind === 'button') for (const r of x.records) r.char = id(r.char);
    else if (x.kind === 'text') for (const r of x.runs) r.font = id(r.font);
    else if (x.kind === 'edittext' && x.font !== undefined) x.font = id(x.font);
    else if (x.kind === 'shape') { x.fills.forEach(fill); for (const l of x.lines) if (l.fill) fill(l.fill); }
    else if (x.kind === 'morph') for (const f of x.fills) { fill(f.start); fill(f.end); }
  }
  const s = streams.get(0);
  if (s) { streams.delete(0); streams.set(to, s); }
  const name = symbols.get(0);
  if (name !== undefined) { symbols.delete(0); symbols.set(to, name); }
}

/** Tags that define something rather than act on a timeline. */
function isDefinition(code: number): boolean {
  return (
    code === TAG.DefineShape || code === TAG.DefineShape2 || code === TAG.DefineShape3 || code === TAG.DefineShape4 ||
    code === TAG.DefineMorphShape || code === TAG.DefineMorphShape2 || code === TAG.DefineBits || code === TAG.DefineBitsJPEG2 ||
    code === TAG.DefineBitsJPEG3 || code === TAG.DefineBitsJPEG4 || code === TAG.DefineBitsLossless || code === TAG.DefineBitsLossless2 ||
    code === TAG.DefineFont || code === TAG.DefineFont2 || code === TAG.DefineFont3 || code === TAG.DefineFont4 ||
    code === TAG.DefineFontInfo || code === TAG.DefineFontInfo2 || code === TAG.DefineText || code === TAG.DefineText2 ||
    code === TAG.DefineEditText || code === TAG.DefineButton || code === TAG.DefineButton2 || code === TAG.DefineButtonCxform ||
    code === TAG.DefineButtonSound || code === TAG.DefineSound || code === TAG.DefineSprite || code === TAG.DefineVideoStream ||
    code === TAG.DefineBinaryData || code === TAG.DefineScalingGrid || code === TAG.DoInitAction ||
    code === TAG.DoABC || code === TAG.SymbolClass || code === TAG.DefineSceneAndFrameLabelData || code === TAG.ImportAssets ||
    code === TAG.ImportAssets2 || code === TAG.VideoFrame
  );
}

/** The document of `movie`. The caller writes the bitmap, video and sound files. */
export function movieDoc(movie: Movie, source: SwfDoc['source']): SwfDoc {
  const characters: Record<number, DocCharacter> = {};
  let video = false;
  for (const [id, c] of movie.characters) {
    if (c.kind === 'bitmap') characters[id] = { kind: 'bitmap', id, width: c.width, height: c.height, file: bitmapFile(id), ...(bitmapOpaque(c) ? { opaque: true } : {}) };
    else if (c.kind === 'sound') characters[id] = { kind: 'sound', id, format: c.format, samples: c.samples };
    else if (c.kind === 'video') {
      characters[id] = { kind: 'video', id, width: c.width, height: c.height, frames: c.frames, smoothing: c.smoothing, file: videoFile(id) };
      video ||= c.data.size > 0;
    } else characters[id] = c;
  }
  const byClass = new Map<string, number>();
  for (const [id, name] of movie.symbols) byClass.set(name.replace('::', '.'), id);
  const scripts: Record<number, FrameScript[]> = {};
  const motions: Record<number, Motion[]> = {};
  const warnings = [...movie.warnings];
  let projection: Partial<Projection> = {};
  for (const abc of movie.scripts) {
    for (const cls of abc.classes) {
      warnings.push(...cls.warnings);
      projection = { ...projection, ...cls.projection };
      const id = byClass.get(cls.name.replace('::', '.'));
      if (id === undefined) continue;
      if (cls.motions.length) motions[id] = cls.motions;
      if (cls.frameScripts.length) scripts[id] = cls.frameScripts.map((s) => (s.opaque ? s : { ...s, code: [] }));
    }
  }
  // AS1/AS2: one script per frame (a frame can hold several DoAction tags)
  for (const [id, list] of movie.actions) {
    const byFrame = new Map<number, FrameScript>();
    for (const s of list) {
      const had = byFrame.get(s.frame);
      if (had) byFrame.set(s.frame, { ...had, actions: [...had.actions, ...s.actions], opaque: had.opaque || s.opaque, code: [...had.code, ...s.code] });
      else byFrame.set(s.frame, s);
    }
    scripts[id] = [...byFrame.values()].map((s) => (s.opaque ? s : { ...s, code: [] }));
  }
  const s = movie.stream;
  return {
    v: DOC_VERSION,
    source,
    swfVersion: movie.version,
    stage: movie.stage,
    fps: movie.fps,
    frameCount: movie.frameCount,
    background: movie.background,
    characters,
    root: movie.root,
    ...(s && s.data.length ? { stream: { file: STREAM_FILE, format: s.format, latencySeek: s.latencySeek, firstFrame: s.firstFrame, blockFrames: s.blockFrames } } : {}),
    scripts,
    symbols: Object.fromEntries(movie.symbols),
    skipped: movie.skipped,
    warnings,
    ...(video ? { video: true } : {}),
    ...(Object.keys(motions).length ? { motions } : {}),
    ...(projection.fov !== undefined || projection.center ? {
      projection: { fov: projection.fov ?? 55, center: projection.center ?? [movie.stage.width / 40, movie.stage.height / 40] },
    } : {}),
  };
}

