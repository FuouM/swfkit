// The frames of a Flash movie as Adobe Flash Player draws them, to compare with the swfkit renderers (RENDERING.md).
// swfkit itself never runs ActionScript: `captureOracle` starts a browser with the NPAPI Flash plugin (Pale Moon, which
// the caller names). A local HTTP server gives a page with a harness movie (written here as bytes: one AS3 class) and
// the movie. The harness loads the movie, draws the stage into a bitmap after each frame and posts the pixels of the
// ticks to capture to the same server, which writes them as PNG. The movie plays from its first frame to play.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_LIMITS, movieDoc, ORACLE_FILE, playRange, readSwf, readTags, SwfError, TAG, type OracleFrame, type SwfOracle, type Tag } from '../format/index';
import { load } from './import';
import { encodePngAsync } from './png';

class Bytes {
  readonly b: number[] = [];
  u8(v: number) { this.b.push(v & 0xff); return this; }
  u16(v: number) { return this.u8(v).u8(v >> 8); }
  u32(v: number) { return this.u16(v & 0xffff).u16(v >>> 16); }
  /** The variable-length u30 and s32 of ABC (7 bits a byte, low bits first). */
  vu(v: number) {
    let x = v >>> 0;
    do { const c = x & 0x7f; x >>>= 7; this.u8(x ? c | 0x80 : c); } while (x);
    return this;
  }
  s24(v: number) { return this.u8(v).u8(v >> 8).u8(v >> 16); }
  f64(v: number) {
    const d = new DataView(new ArrayBuffer(8));
    d.setFloat64(0, v, true);
    for (let i = 0; i < 8; i++) this.u8(d.getUint8(i));
    return this;
  }
  all(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.b.push(a[i]!); return this; }
  /** An ABC string: u30 length, UTF-8. */
  str(s: string) { const u = new TextEncoder().encode(s); return this.vu(u.length).all(u); }
}

/** The ABC constant pool: each entry once, 1-based indices. Names are QNames in package namespaces only. */
class Pool {
  readonly ints: number[] = [];
  readonly doubles: number[] = [];
  readonly strings: string[] = [];
  readonly ns: number[] = [];
  readonly names: [number, number][] = [];
  private readonly keys = new Map<string, number>();
  private idx(key: string, add: () => number) {
    let i = this.keys.get(key);
    if (i === undefined) { i = add(); this.keys.set(key, i); }
    return i;
  }
  str(s: string) { return this.idx(`s:${s}`, () => this.strings.push(s)); }
  qn(pkg: string, name: string) {
    return this.idx(`q:${pkg}:${name}`, () => {
      const ns = this.idx(`n:${pkg}`, () => { const s = this.str(pkg); return this.ns.push(s); });
      const s = this.str(name);
      return this.names.push([ns, s]);
    });
  }
  int(v: number) { return this.idx(`i:${v}`, () => this.ints.push(v)); }
  dbl(v: number) { return this.idx(`d:${v}`, () => this.doubles.push(v)); }
  write(o: Bytes) {
    o.vu(this.ints.length + 1);
    for (const v of this.ints) o.vu(v);
    o.vu(0); // uints
    o.vu(this.doubles.length + 1);
    for (const v of this.doubles) o.f64(v);
    o.vu(this.strings.length + 1);
    for (const s of this.strings) o.str(s);
    o.vu(this.ns.length + 1);
    for (const s of this.ns) o.u8(0x16).vu(s); // PackageNamespace
    o.vu(0); // namespace sets
    o.vu(this.names.length + 1);
    for (const [ns, s] of this.names) o.u8(0x07).vu(ns).vu(s); // QName
  }
}

const OP = {
  jump: 0x10, iffalse: 0x12, ifne: 0x14, iflt: 0x15, ifle: 0x16, popscope: 0x1d, pushbyte: 0x24, pushshort: 0x25, pushtrue: 0x26,
  pushfalse: 0x27, pushstring: 0x2c, pushint: 0x2d, pushdouble: 0x2f, pushscope: 0x30, callproperty: 0x46, returnvoid: 0x47,
  constructsuper: 0x49, constructprop: 0x4a, callpropvoid: 0x4f, newclass: 0x58, findpropstrict: 0x5d, getlex: 0x60,
  setproperty: 0x61, getlocal: 0x62, setlocal: 0x63, getscopeobject: 0x65, getproperty: 0x66, initproperty: 0x68,
  increment: 0x91, add: 0xa0, subtract: 0xa1, modulo: 0xa4, in: 0xb4, getlocal0: 0xd0,
} as const;

/** One method body: opcodes with u30 operands, forward branches to labels. */
class Code {
  private readonly o = new Bytes();
  private readonly at: Record<string, number> = {};
  private readonly jumps: { pos: number; label: string }[] = [];
  op(code: number, ...u30: number[]) {
    this.o.u8(code);
    for (const v of u30) this.o.vu(v);
    return this;
  }
  /** An opcode with one byte operand (pushbyte takes it signed). */
  byte(code: number, v: number) { this.o.u8(code).u8(v); return this; }
  br(code: number, label: string) {
    this.o.u8(code);
    this.jumps.push({ pos: this.o.b.length, label });
    this.o.s24(0);
    return this;
  }
  mark(label: string) { this.at[label] = this.o.b.length; return this; }
  bytes(): number[] {
    const b = this.o.b;
    for (const j of this.jumps) {
      const t = this.at[j.label];
      if (t === undefined) throw new Error(`harness: no label ${j.label}`);
      const d = t - (j.pos + 3);
      b[j.pos] = d & 0xff;
      b[j.pos + 1] = (d >> 8) & 0xff;
      b[j.pos + 2] = (d >> 16) & 0xff;
    }
    return b;
  }
}

/** What the harness needs to know of the movie. Sizes and offsets in px of the stage; `scale` (a whole number) draws
 *  each stage px as scale x scale px of the frame. `background` is 0xRRGGBB. `start` is the first
 *  frame to play (0-based): an AS3 movie goes there on its first tick (an AS1/AS2 movie goes there by the frame actions
 *  of `oracleCopy`). The harness captures the ticks `from`, `from + step`, ... up to `to`. It requests `m.swf`,
 *  `f/<tick>/<ms>/<frame>`, `done` and `e` next to its own URL. */
export interface Harness { width: number; height: number; scale: number; x: number; y: number; fps: number; background: number; from: number; to: number; step: number; start: number }

/** The ABC file of class H (a Sprite): it loads m.swf and posts the stage pixels of each tick to capture (ARGB, rows top-down). */
function harnessAbc(h: Harness): number[] {
  const p = new Pool();
  const pub = (n: string) => p.qn('', n);
  const display = (n: string) => p.qn('flash.display', n);
  const Q = {
    H: pub('H'), Object: pub('Object'), loader: pub('loader'), n: pub('n'), onInit: pub('onInit'), onFrame: pub('onFrame'), onError: pub('onError'),
    onBytes: pub('onBytes'), loadBytes: pub('loadBytes'), dataFormat: pub('dataFormat'), target: pub('target'),
    addChild: pub('addChild'), contentLoaderInfo: pub('contentLoaderInfo'), addEventListener: pub('addEventListener'),
    removeEventListener: pub('removeEventListener'), load: pub('load'), content: pub('content'), currentFrame: pub('currentFrame'),
    draw: pub('draw'), rect: pub('rect'), getPixels: pub('getPixels'), dispose: pub('dispose'), method: pub('method'), data: pub('data'),
    contentType: pub('contentType'), soundTransform: pub('soundTransform'), gotoAndStop: pub('gotoAndStop'), play: pub('play'),
    EventDispatcher: p.qn('flash.events', 'EventDispatcher'), DisplayObject: display('DisplayObject'), InteractiveObject: display('InteractiveObject'),
    DisplayObjectContainer: display('DisplayObjectContainer'), Sprite: display('Sprite'), Loader: display('Loader'), BitmapData: display('BitmapData'),
    Matrix: p.qn('flash.geom', 'Matrix'), URLRequest: p.qn('flash.net', 'URLRequest'),
    URLLoader: p.qn('flash.net', 'URLLoader'), SoundMixer: p.qn('flash.media', 'SoundMixer'), SoundTransform: p.qn('flash.media', 'SoundTransform'),
    getTimer: p.qn('flash.utils', 'getTimer'),
  };
  const s = (v: string) => p.str(v);
  /** `target.addEventListener(type, this[handler])`; `target` pushes the dispatcher. */
  const listen = (c: Code, target: () => void, type: string, handler: number, remove = false) => {
    target();
    c.op(OP.pushstring, s(type)).op(OP.getlocal0).op(OP.getproperty, handler).op(OP.callpropvoid, remove ? Q.removeEventListener : Q.addEventListener, 2);
  };
  /** `new URLLoader().load(new URLRequest(url))`: a GET that tells the server something. */
  const get = (c: Code, url: string) => c.op(OP.findpropstrict, Q.URLLoader).op(OP.constructprop, Q.URLLoader, 0)
    .op(OP.findpropstrict, Q.URLRequest).op(OP.pushstring, s(url)).op(OP.constructprop, Q.URLRequest, 1).op(OP.callpropvoid, Q.load, 1);

  // 0: script init, as compilers write it: the scope chain of the base classes, then the class object
  const script = new Code().op(OP.getlocal0).op(OP.pushscope).byte(OP.getscopeobject, 0);
  const bases = [Q.Object, Q.EventDispatcher, Q.DisplayObject, Q.InteractiveObject, Q.DisplayObjectContainer, Q.Sprite];
  for (const b of bases) script.op(OP.getlex, b).op(OP.pushscope);
  script.op(OP.getlex, Q.Sprite).op(OP.newclass, 0);
  for (let i = 0; i < bases.length; i++) script.op(OP.popscope);
  script.op(OP.initproperty, Q.H).op(OP.returnvoid);

  // 1: class init
  const cinit = new Code().op(OP.getlocal0).op(OP.pushscope).op(OP.returnvoid);

  // 2: constructor: mute, n = 0, add a Loader and listen to it, then download m.swf whole (onBytes starts it): a movie
  // that streams in would run its frame 0 before the frame to play is there
  const iinit = new Code().op(OP.getlocal0).op(OP.pushscope).op(OP.getlocal0).op(OP.constructsuper, 0);
  iinit.op(OP.getlex, Q.SoundMixer).op(OP.findpropstrict, Q.SoundTransform).byte(OP.pushbyte, 0).op(OP.constructprop, Q.SoundTransform, 1)
    .op(OP.setproperty, Q.soundTransform);
  iinit.op(OP.getlocal0).byte(OP.pushbyte, 0).op(OP.setproperty, Q.n);
  iinit.op(OP.getlocal0).op(OP.findpropstrict, Q.Loader).op(OP.constructprop, Q.Loader, 0).op(OP.setproperty, Q.loader);
  iinit.op(OP.getlocal0).op(OP.getlocal0).op(OP.getproperty, Q.loader).op(OP.callpropvoid, Q.addChild, 1);
  const info = () => iinit.op(OP.getlocal0).op(OP.getproperty, Q.loader).op(OP.getproperty, Q.contentLoaderInfo);
  listen(iinit, info, 'init', Q.onInit);
  listen(iinit, info, 'ioError', Q.onError);
  iinit.op(OP.findpropstrict, Q.URLLoader).op(OP.constructprop, Q.URLLoader, 0).op(OP.setlocal, 1);
  iinit.op(OP.getlocal, 1).op(OP.pushstring, s('binary')).op(OP.setproperty, Q.dataFormat);
  listen(iinit, () => iinit.op(OP.getlocal, 1), 'complete', Q.onBytes);
  listen(iinit, () => iinit.op(OP.getlocal, 1), 'ioError', Q.onError);
  iinit.op(OP.getlocal, 1).op(OP.findpropstrict, Q.URLRequest).op(OP.pushstring, s('m.swf'))
    .op(OP.constructprop, Q.URLRequest, 1).op(OP.callpropvoid, Q.load, 1).op(OP.returnvoid);

  /** `if ("currentFrame" in content) { then() }`: the content is an AS3 MovieClip (an AS1/AS2 movie is an AVM1Movie). */
  const ifAs3 = (c: Code, then: (content: () => void) => void, skip: string) => {
    const content = () => c.op(OP.getlocal0).op(OP.getproperty, Q.loader).op(OP.getproperty, Q.content);
    c.op(OP.pushstring, s('currentFrame'));
    content();
    c.op(OP.in).br(OP.iffalse, skip);
    then(content);
    c.mark(skip);
  };

  // 3: onInit(e): an AS3 movie goes to its first frame to play and waits there (gotoAndStop runs that frame's script:
  // when it throws, it throws here once); from now on, one capture after each frame
  const onInit = new Code().op(OP.getlocal0).op(OP.pushscope);
  if (h.start > 0) ifAs3(onInit, (content) => { content(); onInit.op(OP.pushint, p.int(h.start + 1)).op(OP.callpropvoid, Q.gotoAndStop, 1); }, 'avm1');
  listen(onInit, () => onInit.op(OP.getlocal0), 'exitFrame', Q.onFrame);
  onInit.op(OP.returnvoid);

  // 4: onFrame(e). Locals: 2 bitmap, 3 pixel bytes, 4 request, 5 root frame, 6 content, 7 URLLoader. Each tick draws the
  // stage, also a tick that it does not post: BitmapData.draw changes later frames of some movies (in chirumiru, tick 1500
  // shows other background art when ticks 1491-1499 are not drawn)
  const f = new Code().op(OP.getlocal0).op(OP.pushscope);
  if (h.start > 0) {
    // tick 0 shows frame `start`; play() lets the next tick go on (it wins over a stop() in the frame's script)
    f.op(OP.getlocal0).op(OP.getproperty, Q.n).op(OP.pushint, p.int(0)).br(OP.ifne, 'moved');
    ifAs3(f, (content) => { content(); f.op(OP.callpropvoid, Q.play, 0); }, 'moved3');
    f.mark('moved');
  }
  f.op(OP.getlocal0).op(OP.getproperty, Q.n).op(OP.pushint, p.int(h.to)).br(OP.ifle, 'go');
  listen(f, () => f.op(OP.getlocal0), 'exitFrame', Q.onFrame, true);
  get(f, 'done').op(OP.returnvoid);
  f.mark('go');
  const k = h.scale;
  f.op(OP.findpropstrict, Q.BitmapData).op(OP.pushshort, h.width * k).op(OP.pushshort, h.height * k).op(OP.pushfalse).op(OP.pushint, p.int(h.background))
    .op(OP.constructprop, Q.BitmapData, 4).op(OP.setlocal, 2);
  f.op(OP.getlocal, 2).op(OP.getlocal0).op(OP.getproperty, Q.loader);
  if (h.x || h.y || k !== 1) {
    f.op(OP.findpropstrict, Q.Matrix);
    for (const v of [k, 0, 0, k, -h.x * k, -h.y * k]) f.op(OP.pushdouble, p.dbl(v));
    f.op(OP.constructprop, Q.Matrix, 6).op(OP.callpropvoid, Q.draw, 2);
  } else f.op(OP.callpropvoid, Q.draw, 1);
  const skips = h.from > 0 || h.step > 1;
  if (h.from > 0) f.op(OP.getlocal0).op(OP.getproperty, Q.n).op(OP.pushint, p.int(h.from)).br(OP.iflt, 'drop');
  if (h.step > 1) {
    f.op(OP.getlocal0).op(OP.getproperty, Q.n).op(OP.pushint, p.int(h.from)).op(OP.subtract).op(OP.pushint, p.int(h.step)).op(OP.modulo)
      .op(OP.pushint, p.int(0)).br(OP.ifne, 'drop');
  }
  f.op(OP.getlocal, 2).op(OP.getlocal, 2).op(OP.getproperty, Q.rect).op(OP.callproperty, Q.getPixels, 1).op(OP.setlocal, 3);
  f.op(OP.getlocal, 2).op(OP.callpropvoid, Q.dispose, 0);
  // the root frame: an AS3 movie is a MovieClip; an AS1/AS2 movie (AVM1Movie) has no currentFrame
  f.op(OP.getlocal0).op(OP.getproperty, Q.loader).op(OP.getproperty, Q.content).op(OP.setlocal, 6);
  f.op(OP.pushstring, s('currentFrame')).op(OP.getlocal, 6).op(OP.in).br(OP.iffalse, 'avm1');
  f.op(OP.getlocal, 6).op(OP.getproperty, Q.currentFrame).br(OP.jump, 'frame');
  f.mark('avm1').byte(OP.pushbyte, -1);
  f.mark('frame').op(OP.setlocal, 5);
  // POST f/<tick>/<ms>/<frame>
  f.op(OP.findpropstrict, Q.URLRequest).op(OP.pushstring, s('f/')).op(OP.getlocal0).op(OP.getproperty, Q.n).op(OP.add)
    .op(OP.pushstring, s('/')).op(OP.add).op(OP.findpropstrict, Q.getTimer).op(OP.callproperty, Q.getTimer, 0).op(OP.add)
    .op(OP.pushstring, s('/')).op(OP.add).op(OP.getlocal, 5).op(OP.add).op(OP.constructprop, Q.URLRequest, 1).op(OP.setlocal, 4);
  f.op(OP.getlocal, 4).op(OP.pushstring, s('POST')).op(OP.setproperty, Q.method);
  f.op(OP.getlocal, 4).op(OP.pushstring, s('application/octet-stream')).op(OP.setproperty, Q.contentType);
  f.op(OP.getlocal, 4).op(OP.getlocal, 3).op(OP.setproperty, Q.data);
  f.op(OP.findpropstrict, Q.URLLoader).op(OP.constructprop, Q.URLLoader, 0).op(OP.setlocal, 7);
  listen(f, () => f.op(OP.getlocal, 7), 'ioError', Q.onError);
  f.op(OP.getlocal, 7).op(OP.getlocal, 4).op(OP.callpropvoid, Q.load, 1);
  if (skips) f.br(OP.jump, 'next').mark('drop').op(OP.getlocal, 2).op(OP.callpropvoid, Q.dispose, 0);
  f.mark('next');
  f.op(OP.getlocal0).op(OP.getlocal0).op(OP.getproperty, Q.n).op(OP.increment).op(OP.setproperty, Q.n).op(OP.returnvoid);

  // 5: onError(e): tell the server
  const onError = new Code().op(OP.getlocal0).op(OP.pushscope);
  get(onError, 'e').op(OP.returnvoid);

  // 6: onBytes(e): the whole movie is here; play it
  const onBytes = new Code().op(OP.getlocal0).op(OP.pushscope);
  onBytes.op(OP.getlocal0).op(OP.getproperty, Q.loader).op(OP.getlocal, 1).op(OP.getproperty, Q.target).op(OP.getproperty, Q.data)
    .op(OP.callpropvoid, Q.loadBytes, 1).op(OP.returnvoid);

  // method index, parameters, locals, init scope depth, max scope depth
  const methods: [Code, number, number, number, number][] = [
    [script, 0, 1, 1, 8], [cinit, 0, 1, 7, 8], [iinit, 0, 2, 8, 9], [onInit, 1, 2, 8, 9], [f, 1, 8, 8, 9], [onError, 1, 2, 8, 9],
    [onBytes, 1, 2, 8, 9],
  ];
  const o = new Bytes().u16(16).u16(46);
  p.write(o);
  o.vu(methods.length);
  for (const [, params] of methods) {
    o.vu(params).vu(0);
    for (let i = 0; i < params; i++) o.vu(0);
    o.vu(0).u8(0); // name, flags
  }
  o.vu(0); // metadata
  o.vu(1); // classes: the instance, then the class
  o.vu(Q.H).vu(Q.Sprite).u8(0x01).vu(0).vu(2); // sealed, no interfaces, iinit = method 2
  o.vu(6);
  for (const slot of [Q.loader, Q.n]) o.vu(slot).u8(0).vu(0).vu(0).vu(0);
  for (const [name, m] of [[Q.onInit, 3], [Q.onFrame, 4], [Q.onError, 5], [Q.onBytes, 6]] as const) o.vu(name).u8(1).vu(0).vu(m);
  o.vu(1).vu(0); // cinit = method 1, no class traits
  o.vu(1).vu(0).vu(1).vu(Q.H).u8(4).vu(1).vu(0); // one script: init = method 0, trait class H in slot 1
  o.vu(methods.length);
  methods.forEach(([code, , locals, init, max], i) => {
    const b = code.bytes();
    o.vu(i).vu(10).vu(locals).vu(init).vu(max).vu(b.length).all(b).vu(0).vu(0);
  });
  return o.b;
}

/** The harness movie: SWF 17 (Flash Player 11.4), the stage and frame rate of the movie. */
export function harnessSwf(h: Harness): Uint8Array<ArrayBuffer> {
  const o = new Bytes().all([0x46, 0x57, 0x53]).u8(17).u32(0);
  const w = h.width * 20, ht = h.height * 20;
  const nb = Math.max(w, ht).toString(2).length + 1;
  const bits: number[] = [];
  const put = (v: number, k: number) => { for (let i = k - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(nb, 5); put(0, nb); put(w, nb); put(0, nb); put(ht, nb);
  while (bits.length % 8) bits.push(0);
  for (let i = 0; i < bits.length; i += 8) o.u8(bits.slice(i, i + 8).reduce((a, b) => a * 2 + b, 0));
  o.u16(Math.round(h.fps * 256)).u16(1);
  const tag = (code: number, body: number[]) => o.u16((code << 6) | 0x3f).u32(body.length).all(body);
  tag(69, [0x09, 0, 0, 0]); // FileAttributes: AS3, network
  tag(9, [(h.background >> 16) & 0xff, (h.background >> 8) & 0xff, h.background & 0xff]); // SetBackgroundColor
  tag(82, new Bytes().u32(1).u8(0).all(harnessAbc(h)).b); // DoABC: lazy, no name
  tag(76, new Bytes().u16(1).u16(0).all([0x48, 0]).b); // SymbolClass: the main class is H
  o.u16(1 << 6).u16(0); // ShowFrame, End
  const out = Uint8Array.from(o.b);
  new DataView(out.buffer).setUint32(4, out.length, true);
  return out;
}

export interface OracleRun { dir: string; record: SwfOracle; missing: number[]; late: number }

const STREAM_TAGS: Record<number, true> = { [TAG.SoundStreamHead]: true, [TAG.SoundStreamHead2]: true, [TAG.SoundStreamBlock]: true };

/** A tag header: short when the body is short. */
function tagHeader(code: number, len: number): number[] {
  if (len < 63) { const h = (code << 6) | len; return [h & 0xff, h >> 8]; }
  const h = (code << 6) | 63;
  return [h & 0xff, h >> 8, len & 0xff, (len >> 8) & 0xff, (len >> 16) & 0xff, (len >>> 24) & 0xff];
}

/** The bytes of tag `t` as they are in `data` (header and body). */
function rawTag(data: Uint8Array, t: Tag): Uint8Array {
  return data.subarray(t.offset, t.body.byteOffset - data.byteOffset + t.body.length);
}

/** Tags without streamed sound: a sprite with a stream is written again without it. */
function withoutStreams(data: Uint8Array, tags: Tag[]): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const t of tags) {
    if (STREAM_TAGS[t.code]) continue;
    if (t.code === TAG.DefineSprite) {
      const inner = readTags(t.body, 4, t.body.length, DEFAULT_LIMITS, { n: 0 });
      if (inner.some((x) => STREAM_TAGS[x.code])) {
        const parts = [t.body.subarray(0, 4), ...withoutStreams(t.body, inner), Uint8Array.of(0, 0)];
        const len = parts.reduce((n, x) => n + x.length, 0);
        out.push(Uint8Array.from(tagHeader(TAG.DefineSprite, len)), ...parts);
        continue;
      }
    }
    out.push(rawTag(data, t));
  }
  return out;
}

/**
 * The movie as Flash Player plays it for the oracle (uncompressed):
 * - Without streamed sound. The capture is slower than real time, and Flash holds or skips frames of a timeline with a
 *   stream to keep it in time with the sound; without it, each tick is the next frame, as in the swfkit player.
 * - From frame `start`, as the swfkit player plays (past a preloader and a title frame that waits for a click). An
 *   AS1/AS2 movie gets two frame actions: `gotoAndPlay(start)` at the end of frame 0, and `play()` at the end of frame
 *   `start`. The second wins over a `stop()` that a preloader's own goto queued (the actions of the frame it went to
 *   run after the goto). The harness moves an AS3 movie itself.
 */
export function oracleCopy(file: Uint8Array<ArrayBuffer>, start: number): Uint8Array<ArrayBuffer> {
  const swf = readSwf(file);
  const attrs = swf.tags.find((t) => t.code === TAG.FileAttributes);
  const as3 = !!(attrs && attrs.body[0]! & 0x08) || swf.tags.some((t) => t.code === TAG.DoABC);
  const shows = swf.tags.filter((t) => t.code === TAG.ShowFrame);
  /** A short DoAction tag with these actions and ActionEnd. */
  const doAction = (actions: number[]) => Uint8Array.from([...tagHeader(TAG.DoAction, actions.length + 1), ...actions, 0x00]);
  const before = new Map<Tag, Uint8Array>();
  if (!as3 && start > 0 && shows.length > start) {
    // ActionGotoFrame (0x81, 2 bytes: the frame), ActionPlay (0x06)
    before.set(shows[0]!, doAction([0x81, 2, 0, start & 0xff, start >> 8, 0x06]));
    before.set(shows[start]!, doAction([0x06]));
  }
  const parts: Uint8Array[] = [swf.data.subarray(0, swf.tags[0]?.offset ?? swf.data.length)];
  for (const t of swf.tags) {
    const pre = before.get(t);
    if (pre) parts.push(pre);
    parts.push(...withoutStreams(swf.data, [t]));
  }
  parts.push(Uint8Array.of(0, 0));
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let p = 0;
  for (const x of parts) { out.set(x, p); p += x.length; }
  out.set([0x46, 0x57, 0x53], 0);
  new DataView(out.buffer).setUint32(4, out.length, true);
  return out;
}

/** Preferences of the browser profile in folder `profile`: Flash runs without a click, no first-run page, no update, no
 *  session restore. The oracle stops the browser with a kill, and the browser counts each kill as a crash: without the
 *  two `toolkit.startup` preferences it opens its safe mode window after a few captures and waits there. */
function prefs(profile: string): Record<string, boolean | number | string> {
  return {
    'plugin.state.flash': 2, 'plugins.click_to_play': false, 'plugins.hide_infobar_for_outdated_plugin': true, 'plugins.update.notifyUser': false,
    'extensions.blocklist.enabled': false, 'browser.shell.checkDefaultBrowser': false, 'browser.startup.homepage_override.mstone': 'ignore',
    'startup.homepage_welcome_url': '', 'browser.startup.page': 0, 'browser.sessionstore.resume_from_crash': false, 'app.update.enabled': false,
    'app.update.auto': false, 'browser.tabs.warnOnClose': false, 'dom.ipc.plugins.timeoutSecs': -1, 'dom.ipc.plugins.hangUITimeoutSecs': 0,
    'browser.cache.disk.parent_directory': profile, 'toolkit.startup.max_resumed_crashes': -1, 'toolkit.startup.recent_crashes': 0,
  };
}

/** The frame rate of a capture, also for a movie with a lower rate: Flash Player plays the movie as fast as it can (about
 *  50 to 60 fps in Pale Moon; a higher rate plays no faster). Each tick is still one frame of the movie: Flash Player
 *  draws every frame, also when it is late, and a capture at this rate gives the same pixels and root frames as one at
 *  12 fps (nekomiko and chirumiru, every 10th tick). A script that reads the clock sees another time than in real play. */
export const CAPTURE_FPS = 60;

/** The NPAPI Flash plugin in folder `dir` (NPSWF64_*.dll or NPSWF32_*.dll). */
function pluginIn(dir: string): string {
  const dll = existsSync(dir) ? readdirSync(dir).find((f) => /^NPSWF(64|32)_.*\.dll$/i.test(f)) : undefined;
  if (!dll) throw new SwfError(`no Flash plugin (NPSWF64_*.dll) in ${dir}`);
  return dll;
}

/**
 * Plays the SWF with the Flash plugin of folder `plugins` in the browser `browser` (Pale Moon, with its profile in
 * folder `profile`, which this writes) and writes the stage of ticks `from`, `from + step`, ... up to `to` (tick 0 is
 * the first frame to play; default: every frame to play) as `<out>/<tick>.png`, with `oracle.json`. `scale` (1 to 8,
 * default 1) draws each stage px as scale x scale px. The folder `out` is replaced as a whole. The movie plays every
 * frame at `CAPTURE_FPS`. The browser shows its window while it plays and is stopped at the end. Fails when the
 * frames do not come in time (Flash Player plays at least 6 fps: `(to + 1) / 6` s plus 30 s, at least 60 s).
 */
export async function captureOracle(file: string, o: { browser: string; plugins: string; profile: string; out: string; from?: number; to?: number; step?: number; quality?: string; scale?: number }): Promise<OracleRun> {
  const quality = o.quality ?? 'high', scale = o.scale ?? 1;
  if (!(Number.isInteger(scale) && scale >= 1 && scale <= 8)) throw new SwfError(`bad scale ${scale} (a whole number, 1 to 8)`);
  if (!['low', 'medium', 'high', 'best'].includes(quality)) throw new SwfError(`bad quality '${quality}' (low, medium, high or best)`);
  if (!existsSync(o.browser)) throw new SwfError(`no browser program ${o.browser}`);
  const plugin = pluginIn(o.plugins);
  const { movie, bytes } = load(file);
  const range = playRange(movieDoc(movie, { file: path.basename(file), sha256: '' }));
  const from = o.from ?? 0, to = o.to ?? range.frames - 1, step = o.step ?? 1;
  if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= from)) throw new SwfError(`bad tick range ${from}..${to}`);
  if (!(Number.isInteger(step) && step >= 1)) throw new SwfError(`bad step ${step} (a whole number, 1 or more)`);
  const ticks: number[] = [];
  for (let t = from; t <= to; t += step) ticks.push(t);
  const [r, g, b] = movie.background;
  const width = Math.ceil(movie.stage.width / 20), height = Math.ceil(movie.stage.height / 20);
  const dir = o.out;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  mkdirSync(path.join(o.profile, 'tmp'), { recursive: true });
  writeFileSync(path.join(o.profile, 'user.js'), Object.entries(prefs(o.profile)).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
  const swf = { 'content-type': 'application/x-shockwave-flash' };
  const harness = harnessSwf({
    width, height, scale, x: movie.stage.x / 20, y: movie.stage.y / 20, fps: CAPTURE_FPS, background: (r << 16) | (g << 8) | b, from, to, step, start: range.from,
  });
  const copy = oracleCopy(bytes, range.from);
  const page = `<!doctype html><html><body style="margin:0;background:#000"><embed src="h.swf" type="application/x-shockwave-flash" width="${width}" height="${height}" quality="${quality}" allowscriptaccess="sameDomain"></body></html>`;

  const frames: OracleFrame[] = [];
  const writes: Promise<void>[] = [];
  const done = Promise.withResolvers<void>();
  /** Requests that are not a frame, done or error: they name what went wrong. */
  const stray: string[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/') return new Response(page, { headers: { 'content-type': 'text/html' } });
      if (url.pathname === '/h.swf') return new Response(harness, { headers: swf });
      if (url.pathname === '/m.swf') return new Response(copy, { headers: swf });
      const m = /^\/f\/(\d+)\/(\d+)\/(-?\d+)$/.exec(url.pathname);
      if (m && req.method === 'POST') {
        const tick = Number(m[1]);
        frames.push({ tick, ms: Number(m[2]), frame: Number(m[3]) });
        const w = req.arrayBuffer().then((argb) => writePixels(path.join(dir, `${tick}.png`), width * scale, height * scale, new Uint8Array(argb)));
        writes.push(w);
        await w;
        return new Response('ok');
      }
      if (url.pathname === '/done') done.resolve();
      else if (url.pathname === '/e') {
        done.reject(new SwfError(`Flash could not load the movie or post a frame${stray.length ? `; other requests: ${stray.join(', ')}` : ''}`));
      } else if (url.pathname !== '/favicon.ico') stray.push(`${req.method} ${url.pathname}${url.search}`);
      return new Response('', { status: url.pathname === '/done' || url.pathname === '/e' ? 200 : 404 });
    },
  });
  const proc = Bun.spawn([o.browser, '-no-remote', '-profile', o.profile, `http://127.0.0.1:${server.port}/`], {
    env: { ...process.env, MOZ_PLUGIN_PATH: path.resolve(o.plugins), MOZ_NO_REMOTE: '1', TMP: path.join(o.profile, 'tmp'), TEMP: path.join(o.profile, 'tmp') },
    stdout: 'ignore', stderr: 'ignore',
  });
  const seconds = Math.max(60, (to + 1) / 6 + 30);
  const timer = setTimeout(() => done.reject(new SwfError(
    `Flash sent ${frames.length} of ${ticks.length} frames in ${Math.round(seconds)} s${stray.length ? `; other requests: ${stray.join(', ')}` : ''}`,
  )), seconds * 1000);
  try {
    await done.promise;
    // the last posts can come after the done request
    for (let i = 0; i < 50 && frames.length < ticks.length; i++) await Bun.sleep(100);
    await Promise.all(writes);
  } finally {
    clearTimeout(timer);
    if (process.platform === 'win32') Bun.spawnSync(['taskkill', '/PID', String(proc.pid), '/T', '/F'], { stdout: 'ignore', stderr: 'ignore' });
    else proc.kill();
    void server.stop(true);
  }
  frames.sort((a, b) => a.tick - b.tick);
  const record: SwfOracle = {
    file: path.basename(file), player: plugin, stage: [movie.stage.width / 20, movie.stage.height / 20], fps: movie.fps, from, to, frames,
    ...(scale !== 1 ? { scale } : {}),
  };
  writeFileSync(path.join(dir, ORACLE_FILE), JSON.stringify(record));
  const have = new Set(frames.map((x) => x.tick));
  const missing = ticks.filter((t) => !have.has(t));
  // two captured frames are `step` frame times apart
  let late = 0;
  for (let i = 1; i < frames.length; i++) if (frames[i]!.ms - frames[i - 1]!.ms > ((step + 0.5) * 1000) / CAPTURE_FPS) late++;
  return { dir, record, missing, late };
}

/** Writes the pixels of `BitmapData.getPixels` (ARGB, rows top-down) as an RGBA PNG. */
async function writePixels(file: string, width: number, height: number, argb: Uint8Array): Promise<void> {
  if (argb.length !== width * height * 4) throw new SwfError(`Flash posted ${argb.length} bytes for a ${width}x${height} frame`);
  const data = new Uint8Array(argb.length);
  for (let i = 0; i < argb.length; i += 4) {
    data[i] = argb[i + 1]!;
    data[i + 1] = argb[i + 2]!;
    data[i + 2] = argb[i + 3]!;
    data[i + 3] = argb[i]!;
  }
  await Bun.write(file, await encodePngAsync({ width, height, data }));
}
