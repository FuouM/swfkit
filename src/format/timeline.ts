// Timelines (the root and each DefineSprite): per frame, the display list operations, labels and sound events.
// Also buttons, filters, blend modes and sound (stream and event).
import { Reader, SwfError, type ColorTransform, type Matrix, type Rgba } from './reader.ts';
import { countTag, TAG, tagName, type Tag } from './tags.ts';
import { loadVisible } from './as2.ts';

export type BlendMode =
  | 'normal' | 'layer' | 'multiply' | 'screen' | 'lighten' | 'darken' | 'difference' | 'add' | 'subtract'
  | 'invert' | 'alpha' | 'erase' | 'overlay' | 'hardlight';
const BLENDS: BlendMode[] = ['normal', 'normal', 'layer', 'multiply', 'screen', 'lighten', 'darken', 'difference', 'add', 'subtract', 'invert', 'alpha', 'erase', 'overlay', 'hardlight'];

export type Filter =
  | { type: 'dropShadow'; color: Rgba; blurX: number; blurY: number; angle: number; distance: number; strength: number; inner: boolean; knockout: boolean; hideObject: boolean; passes: number }
  | { type: 'blur'; blurX: number; blurY: number; passes: number }
  | { type: 'glow'; color: Rgba; blurX: number; blurY: number; strength: number; inner: boolean; knockout: boolean; passes: number }
  | { type: 'bevel'; shadow: Rgba; highlight: Rgba; blurX: number; blurY: number; angle: number; distance: number; strength: number; inner: boolean; knockout: boolean; onTop: boolean; passes: number }
  | { type: 'gradientGlow' | 'gradientBevel'; colors: Rgba[]; ratios: number[]; blurX: number; blurY: number; angle: number; distance: number; strength: number; inner: boolean; knockout: boolean; onTop: boolean; passes: number }
  | { type: 'convolution'; cols: number; rows: number; divisor: number; bias: number; matrix: number[]; color: Rgba; clamp: boolean; preserveAlpha: boolean }
  | { type: 'colorMatrix'; matrix: number[] };

/** One PlaceObject. Fields that are not set keep their value on a move. */
export interface PlaceOp {
  op: 'place';
  depth: number;
  /** A move changes the object at `depth`; without it the place makes a new object. */
  move: boolean;
  char?: number;
  matrix?: Matrix;
  cx?: ColorTransform;
  ratio?: number;
  name?: string;
  /** This object masks the depths above it up to `clip`. */
  clip?: number;
  filters?: Filter[];
  blend?: BlendMode;
  cache?: boolean;
  visible?: boolean;
  className?: string;
  /** AS2 clip actions are present. swfkit reads one thing from them: what the load event sets `_visible` to (in
   *  `visible`). */
  clipActions?: boolean;
}

export interface RemoveOp { op: 'remove'; depth: number }

export interface Frame {
  ops: (PlaceOp | RemoveOp)[];
  label?: string;
  /** Event sounds started on this frame. */
  sounds?: SoundStart[];
}

export interface Timeline { frames: Frame[] }

export interface Sprite {
  kind: 'sprite';
  id: number;
  timeline: Timeline;
}

export interface ButtonRecord {
  states: ('up' | 'over' | 'down' | 'hit')[];
  char: number;
  depth: number;
  matrix: Matrix;
  cx?: ColorTransform;
  filters?: Filter[];
  blend?: BlendMode;
}

export interface Button { kind: 'button'; id: number; records: ButtonRecord[] }

export interface SoundStart { sound: number; stop: boolean; noMultiple: boolean; loops: number; inPoint?: number; outPoint?: number }

export interface SoundFormat {
  /** 0 raw, 1 ADPCM, 2 MP3, 3 raw little-endian, 4-6 Nellymoser, 11 Speex. */
  codec: number;
  rate: number;
  stereo: boolean;
  bits16: boolean;
}

export interface EventSound { kind: 'sound'; id: number; format: SoundFormat; samples: number; data: Uint8Array }

/** The streamed sound of one timeline. */
export interface SoundStream {
  format: SoundFormat;
  /** MP3: samples to skip at the start (decoder latency). */
  latencySeek: number;
  /** The frame of the first block. */
  firstFrame: number;
  /** Frames that have a block. */
  blockFrames: number;
  /** The blocks joined (MP3: whole MP3 frames). */
  data: Uint8Array;
}

const RATES = [5512, 11025, 22050, 44100];

function soundFormat(r: Reader): SoundFormat {
  r.align();
  const codec = r.ub(4);
  const rate = RATES[r.ub(2)]!;
  const bits16 = r.flag();
  const stereo = r.flag();
  return { codec, rate, stereo, bits16 };
}

/** The common tail of the bevel and gradient filters: blur, angle, distance, strength, flags and passes. */
function bevelTail(r: Reader) {
  const blurX = r.fixed16(), blurY = r.fixed16(), angle = r.fixed16(), distance = r.fixed16(), strength = r.fixed8();
  const inner = r.flag(), knockout = r.flag();
  r.flag(); // composite source
  const onTop = r.flag(), passes = r.ub(4);
  return { blurX, blurY, angle, distance, strength, inner, knockout, onTop, passes };
}

function readFilters(r: Reader): Filter[] {
  const n = r.u8();
  const out: Filter[] = [];
  for (let i = 0; i < n; i++) {
    const t = r.u8();
    switch (t) {
      case 0: {
        const color = r.rgba(), blurX = r.fixed16(), blurY = r.fixed16(), angle = r.fixed16(), distance = r.fixed16(), strength = r.fixed8();
        const inner = r.flag(), knockout = r.flag(), composite = r.flag(), passes = r.ub(5);
        out.push({ type: 'dropShadow', color, blurX, blurY, angle, distance, strength, inner, knockout, hideObject: !composite, passes });
        break;
      }
      case 1: {
        const blurX = r.fixed16(), blurY = r.fixed16();
        const passes = r.ub(5);
        r.ub(3);
        out.push({ type: 'blur', blurX, blurY, passes });
        break;
      }
      case 2: {
        const color = r.rgba(), blurX = r.fixed16(), blurY = r.fixed16(), strength = r.fixed8();
        const inner = r.flag(), knockout = r.flag();
        r.flag();
        const passes = r.ub(5);
        out.push({ type: 'glow', color, blurX, blurY, strength, inner, knockout, passes });
        break;
      }
      case 3: {
        const shadow = r.rgba(), highlight = r.rgba();
        out.push({ type: 'bevel', shadow, highlight, ...bevelTail(r) });
        break;
      }
      case 4: case 7: {
        const nc = r.u8();
        const colors: Rgba[] = [], ratios: number[] = [];
        for (let k = 0; k < nc; k++) colors.push(r.rgba());
        for (let k = 0; k < nc; k++) ratios.push(r.u8());
        out.push({ type: t === 4 ? 'gradientGlow' : 'gradientBevel', colors, ratios, ...bevelTail(r) });
        break;
      }
      case 5: {
        const cols = r.u8(), rows = r.u8(), divisor = r.f32(), bias = r.f32();
        const matrix: number[] = [];
        for (let k = 0; k < cols * rows; k++) matrix.push(r.f32());
        const color = r.rgba();
        r.ub(6);
        const clamp = r.flag(), preserveAlpha = r.flag();
        out.push({ type: 'convolution', cols, rows, divisor, bias, matrix, color, clamp, preserveAlpha });
        break;
      }
      case 6: {
        const matrix: number[] = [];
        for (let k = 0; k < 20; k++) matrix.push(r.f32());
        out.push({ type: 'colorMatrix', matrix });
        break;
      }
      default:
        throw new SwfError(`unknown filter type ${t}`);
    }
    r.align();
  }
  return out;
}

/** The events of a clip (the event flags of its clip actions) that a mouse or a key makes: mouse move, down and up,
 *  key down and up, press, release, release outside, roll over and out, drag over and out, key press. */
export const INPUT_EVENTS = 0x3fcf8;

/** The actions of one event handler of a clip (`events`: the event flags). */
export interface ClipActions { events: number; body: Uint8Array }

/** PlaceObject2 (`version` 2) or PlaceObject3 (`version` 3). `swf`: the SWF version of the file. `seen` gets the
 *  clip actions of the tag. */
export function readPlace(body: Uint8Array, version: number, swf: number, seen?: ClipActions[]): PlaceOp {
  const r = new Reader(body);
  const f1 = r.u8();
  const f2 = version === 3 ? r.u8() : 0;
  const op: PlaceOp = { op: 'place', depth: r.u16(), move: !!(f1 & 0x01) };
  const hasImage = !!(f2 & 0x10), hasClassName = !!(f2 & 0x08);
  if (hasClassName || (hasImage && f1 & 0x02)) op.className = r.string();
  if (f1 & 0x02) op.char = r.u16();
  if (f1 & 0x04) op.matrix = r.matrix();
  if (f1 & 0x08) op.cx = r.cxform(true);
  if (f1 & 0x10) op.ratio = r.u16();
  if (f1 & 0x20) op.name = r.string();
  if (f1 & 0x40) op.clip = r.u16();
  if (f2 & 0x01) op.filters = readFilters(r);
  if (f2 & 0x02) op.blend = BLENDS[r.u8()] ?? 'normal';
  if (f2 & 0x04) op.cache = r.u8() !== 0;
  if (f2 & 0x20) op.visible = r.u8() !== 0;
  if (f2 & 0x40) r.rgba(); // opaque background
  if (f1 & 0x80) {
    op.clipActions = true;
    // the event flags are 2 bytes up to SWF 5, then 4. The load event is bit 0 of the first byte.
    const flags = () => (swf >= 6 ? r.u32() : r.u16());
    r.u16();
    flags();
    for (let ev = flags(); ev !== 0; ev = flags()) {
      const size = r.u32();
      // a key press event has its key code before the actions
      const key = swf >= 6 && ev & 0x20000 ? 1 : 0;
      r.skip(key);
      const actions = r.bytesN(size - key);
      seen?.push({ events: ev, body: actions });
      const v = ev & 0x01 ? loadVisible(actions) : undefined;
      if (v !== undefined) op.visible = v;
    }
  }
  return op;
}

/** PlaceObject (version 1). */
function readPlace1(body: Uint8Array): PlaceOp {
  const r = new Reader(body);
  const op: PlaceOp = { op: 'place', depth: 0, move: false };
  op.char = r.u16();
  op.depth = r.u16();
  op.matrix = r.matrix();
  if (r.left > 0) op.cx = r.cxform(false);
  return op;
}

function readStartSound(r: Reader, sound: number): SoundStart {
  r.align();
  r.ub(2);
  const stop = r.flag(), noMultiple = r.flag(), hasEnvelope = r.flag(), hasLoops = r.flag(), hasOut = r.flag(), hasIn = r.flag();
  const s: SoundStart = { sound, stop, noMultiple, loops: 1 };
  if (hasIn) s.inPoint = r.u32();
  if (hasOut) s.outPoint = r.u32();
  if (hasLoops) s.loops = r.u16();
  if (hasEnvelope) { const n = r.u8(); r.skip(n * 8); }
  return s;
}

export interface TimelineRead {
  timeline: Timeline;
  stream?: SoundStream;
  /** Tags that this reader does not use, by name, with counts. */
  skipped: Record<string, number>;
  /** AS1/AS2 frame actions (DoAction), as bytes: `readActions` of as2.ts reads them. */
  actions: { frame: number; body: Uint8Array }[];
  /** The clip actions of the place tags. */
  events: ClipActions[];
}

/** Control tags of a timeline. Definition tags are handled by the caller and are not passed here. */
export function readTimeline(tags: Tag[], swf: number): TimelineRead {
  const frames: Frame[] = [];
  let cur: Frame = { ops: [] };
  const skipped: Record<string, number> = {};
  let stream: SoundStream | undefined;
  const blocks: Uint8Array[] = [];
  const actions: TimelineRead['actions'] = [];
  const events: ClipActions[] = [];
  for (const t of tags) {
    switch (t.code) {
      case TAG.ShowFrame: frames.push(cur); cur = { ops: [] }; break;
      case TAG.PlaceObject: cur.ops.push(readPlace1(t.body)); break;
      case TAG.PlaceObject2: cur.ops.push(readPlace(t.body, 2, swf, events)); break;
      case TAG.PlaceObject3: cur.ops.push(readPlace(t.body, 3, swf, events)); break;
      case TAG.RemoveObject: { const r = new Reader(t.body); r.u16(); cur.ops.push({ op: 'remove', depth: r.u16() }); break; }
      case TAG.RemoveObject2: cur.ops.push({ op: 'remove', depth: new Reader(t.body).u16() }); break;
      case TAG.FrameLabel: cur.label = new Reader(t.body).string(); break;
      case TAG.DoAction: actions.push({ frame: frames.length, body: t.body }); break;
      case TAG.StartSound: { const r = new Reader(t.body); const id = r.u16(); (cur.sounds ??= []).push(readStartSound(r, id)); break; }
      case TAG.SoundStreamHead: case TAG.SoundStreamHead2: {
        const r = new Reader(t.body);
        soundFormat(r); // playback format: the player's choice
        const format = soundFormat(r);
        r.u16(); // samples per block
        const latencySeek = format.codec === 2 && r.left >= 2 ? r.s16() : 0;
        stream = { format, latencySeek, firstFrame: -1, blockFrames: 0, data: new Uint8Array(0) };
        break;
      }
      case TAG.SoundStreamBlock: {
        if (!stream) break;
        if (stream.firstFrame < 0) stream.firstFrame = frames.length;
        stream.blockFrames++;
        // MP3 blocks start with sample count (u16) and seek samples (s16)
        blocks.push(stream.format.codec === 2 ? t.body.subarray(4) : t.body);
        break;
      }
      default: countTag(skipped, tagName(t.code));
    }
  }
  if (cur.ops.length || cur.label || cur.sounds) frames.push(cur);
  if (stream) {
    const len = blocks.reduce((n, b) => n + b.length, 0);
    const data = new Uint8Array(len);
    let p = 0;
    for (const b of blocks) { data.set(b, p); p += b.length; }
    stream.data = data;
  }
  return { timeline: { frames }, stream, skipped, actions, events };
}

/** Button records up to the end flag. DefineButton2 records carry a colour transform (and filters and blend from v8). */
function readButtonRecords(r: Reader, v2: boolean): ButtonRecord[] {
  const records: ButtonRecord[] = [];
  for (;;) {
    const f = r.u8();
    if (f === 0) break;
    const states: ButtonRecord['states'] = [];
    if (f & 0x01) states.push('up');
    if (f & 0x02) states.push('over');
    if (f & 0x04) states.push('down');
    if (f & 0x08) states.push('hit');
    const rec: ButtonRecord = { states, char: r.u16(), depth: r.u16(), matrix: r.matrix() };
    if (v2) {
      rec.cx = r.cxform(true);
      if (f & 0x10) rec.filters = readFilters(r);
      if (f & 0x20) rec.blend = BLENDS[r.u8()] ?? 'normal';
    }
    records.push(rec);
  }
  return records;
}

export function readButton2(body: Uint8Array): Button {
  const r = new Reader(body);
  const id = r.u16();
  r.u8(); // track as menu
  r.u16(); // action offset
  return { kind: 'button', id, records: readButtonRecords(r, true) };
}

/** DefineButton (version 1): records without colour transforms (DefineButtonCxform adds one); actions are not read. */
export function readButton1(body: Uint8Array): Button {
  const r = new Reader(body);
  const id = r.u16();
  return { kind: 'button', id, records: readButtonRecords(r, false) };
}

/** The action lists of a button (DefineButton, or DefineButton2 with `v2`): they run on a mouse or key event. */
export function buttonActions(body: Uint8Array, v2: boolean): Uint8Array[] {
  const r = new Reader(body);
  r.u16();
  if (!v2) {
    readButtonRecords(r, false);
    return [r.rest()];
  }
  r.u8();
  // the offset counts from its own field (byte 3). Each list: its size (0 for the last list), the conditions, actions.
  const offset = r.u16();
  const out: Uint8Array[] = [];
  for (let p = offset ? 3 + offset : body.length; p + 4 <= body.length;) {
    const size = body[p]! | (body[p + 1]! << 8);
    const end = size ? Math.min(p + size, body.length) : body.length;
    out.push(body.subarray(p + 4, end));
    p = end;
  }
  return out;
}

export function readSound(body: Uint8Array): EventSound {
  const r = new Reader(body);
  const id = r.u16();
  const format = soundFormat(r);
  const samples = r.u32();
  let data = r.rest();
  if (format.codec === 2 && data.length >= 2) data = data.subarray(2); // seek samples
  return { kind: 'sound', id, format, samples, data };
}
