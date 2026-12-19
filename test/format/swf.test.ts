// The SWF reader on crafted files: well-formed shapes and timelines, and broken or hostile input that must give a
// SwfError (never a crash, a hang or a huge allocation).
import { expect, test } from 'bun:test';
import { deflateSync } from 'node:zlib';
import { readActions, readMotions, readMovie, readPlace, readSwf, scriptNames, SwfError, TAG, type Ins, type Shape } from '../../src/format/index.ts';

class Bits {
  bytes: number[] = [];
  private acc = 0;
  private n = 0;
  ub(v: number, bits: number) {
    for (let i = bits - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | (Math.floor(v / 2 ** i) & 1);
      if (++this.n === 8) { this.bytes.push(this.acc); this.acc = 0; this.n = 0; }
    }
    return this;
  }
  sb(v: number, bits: number) { return this.ub(v < 0 ? v + 2 ** bits : v, bits); }
  align() { if (this.n) this.ub(0, 8 - this.n); return this; }
  u8(v: number) { this.align(); this.bytes.push(v & 255); return this; }
  u16(v: number) { return this.u8(v).u8(v >> 8); }
  u32(v: number) { return this.u16(v & 0xffff).u16(v >>> 16); }
  rect(x0: number, x1: number, y0: number, y1: number) { this.align(); this.ub(15, 5); for (const v of [x0, x1, y0, y1]) this.sb(v, 15); return this.align(); }
}

function tag(code: number, body: number[]): number[] {
  const w = new Bits();
  if (body.length < 63) w.u16((code << 6) | body.length);
  else w.u16((code << 6) | 63).u32(body.length);
  return [...w.bytes, ...body];
}

function file(tags: number[][], frames = 1): Uint8Array {
  const h = new Bits().rect(0, 2000, 0, 2000).u16(30 << 8).u16(frames);
  const body = [...h.bytes, ...tags.flat(), 0, 0];
  const out = new Bits().u8(0x46).u8(0x57).u8(0x53).u8(10).u32(8 + body.length);
  return new Uint8Array([...out.bytes, ...body]);
}

/** DefineShape 1: a 1000-twip square with the fill on the left of each edge (fill0), so the reader must reverse them. */
function square(id: number): number[] {
  const w = new Bits().u16(id).rect(0, 1000, 0, 1000);
  w.u8(1).u8(0).u8(255).u8(0).u8(0); // one solid red fill
  w.u8(0); // no lines
  w.ub(1, 4).ub(0, 4); // 1 fill bit, 0 line bits
  w.ub(0, 1).ub(0, 1).ub(0, 1).ub(0, 1).ub(1, 1).ub(1, 1); // style change: fill0 + move
  w.ub(11, 5).sb(0, 11).sb(0, 11); // move to 0,0
  w.ub(1, 1); // fill0 = 1
  for (const [dx, dy] of [[1000, 0], [0, 1000], [-1000, 0], [0, -1000]]) {
    w.ub(1, 1).ub(1, 1).ub(10, 4).ub(1, 1).sb(dx!, 12).sb(dy!, 12); // straight, general line, 12 bits
  }
  w.ub(0, 6); // end
  return [...w.align().bytes];
}

function place(depth: number, char: number): number[] {
  return [...new Bits().u8(0x02).u16(depth).u16(char).bytes];
}

test('a square with fill0 edges becomes one closed contour, wound the other way', () => {
  const m = readMovie(file([tag(TAG.DefineShape, square(1)), tag(TAG.PlaceObject2, place(1, 1)), tag(TAG.ShowFrame, [])]));
  expect(m.warnings).toEqual([]);
  const s = m.characters.get(1) as Shape;
  expect(s.fills[0]).toEqual({ type: 'solid', color: [255, 0, 0, 255] });
  expect(s.paths).toEqual([{ kind: 'fill', style: 0, path: [0, 1000, 0, 1, 0, 0, 1, 0, 1000, 1, 1000, 1000, 1, 1000, 0] }]);
  expect(m.root.frames).toEqual([{ ops: [{ op: 'place', depth: 1, move: false, char: 1 }] }]);
});

test('not a SWF, a cut header and a too large file give SwfError', () => {
  expect(() => readSwf(new Uint8Array([1, 2, 3]))).toThrow(SwfError);
  expect(() => readSwf(new TextEncoder().encode('GIF89a......'))).toThrow(SwfError);
  expect(() => readSwf(new Uint8Array([0x46, 0x57, 0x53, 10, 20, 0, 0, 0, 0x78]))).toThrow(SwfError);
  const big = new Bits().u8(0x43).u8(0x57).u8(0x53).u8(10).u32(0xffffffff);
  expect(() => readSwf(new Uint8Array(big.bytes))).toThrow(/over the limit/);
});

test('a zlib stream that inflates past its header length stops at the header length', () => {
  const inner = file([tag(TAG.ShowFrame, [])]).subarray(8);
  const bomb = deflateSync(new Uint8Array([...inner, ...new Uint8Array(10_000_000)]));
  const hdr = new Bits().u8(0x43).u8(0x57).u8(0x53).u8(10).u32(8 + inner.length);
  expect(() => readSwf(new Uint8Array([...hdr.bytes, ...bomb]))).toThrow(SwfError);
});

test('a tag that claims more bytes than the file has gives SwfError', () => {
  const f = file([tag(TAG.ShowFrame, [])]);
  // a ShowFrame header that claims 62 body bytes, with none after it
  const bad = new Uint8Array([...f.subarray(0, f.length - 4), (1 << 6) | 62, 0x00]);
  new DataView(bad.buffer).setUint32(4, bad.length, true);
  expect(() => readSwf(bad)).toThrow(/runs past the end/);
});

test('a broken shape is a warning, the rest of the movie loads', () => {
  const m = readMovie(file([tag(TAG.DefineShape, [1, 0, 0xff]), tag(TAG.DefineShape, square(2)), tag(TAG.ShowFrame, [])]));
  expect(m.warnings.length).toBe(1);
  expect(m.characters.has(2)).toBe(true);
});

test('AS2 frame actions: gotoFrame then play is gotoAndPlay, tellTarget names a child, other actions are opaque', () => {
  const s = readActions(new Uint8Array([0x81, 2, 0, 4, 0, 0x06, 0x8b, 3, 0, 0x6d, 0x63, 0, 0x07, 0x8b, 1, 0, 0, 0x96, 1, 0, 0, 0]), 5);
  expect(s.actions).toEqual([{ call: 'gotoAndPlay', target: '', frame: 5 }, { call: 'stop', target: 'mc' }]);
  expect(s.opaque).toBe(true);
  expect(s.frame).toBe(5);
});

test('AS2 frame actions: random(n) == k chooses between timeline actions', () => {
  const int = (v: number) => [0x96, 5, 0, 7, v, 0, 0, 0];
  const s = readActions(new Uint8Array([
    ...int(3), 0x30, ...int(0), 0x49, 0x12, 0x9d, 2, 0, 11, 0,
    0x8c, 2, 0, 0x61, 0, 0x06, 0x99, 2, 0, 5, 0,
    0x81, 2, 0, 0, 0, 0,
  ]), 3);
  expect(s.actions).toEqual([{ call: 'random', target: '', n: 3, eq: 0, hit: [{ call: 'gotoAndPlay', target: '', frame: 'a' }], miss: [{ call: 'gotoAndStop', target: '', frame: 1 }] }]);
  expect(s.opaque).toBe(false);
});

test('a clip whose load event sets this._visible = false is placed hidden', () => {
  const str = (s: string) => [0, ...[...s].map((c) => c.charCodeAt(0)), 0];
  const push = (v: number[]) => [0x96, v.length, 0, ...v];
  const actions = [...push(str('this')), 0x1c, ...push([...str('_visible'), 5, 0]), 0x4f, 0];
  const w = new Bits().u8(0x82).u16(1).u16(5).u16(0).u32(1).u32(1).u32(actions.length);
  const op = readPlace(new Uint8Array([...w.bytes, ...actions, 0, 0, 0, 0]), 2, 8);
  expect(op.visible).toBe(false);
  expect(op.char).toBe(5);
});

test('AS2 frame actions: this._visible = false counts when it runs each time', () => {
  const str = (s: string) => [0, ...[...s].map((c) => c.charCodeAt(0)), 0];
  const push = (v: number[]) => [0x96, v.length, 0, ...v];
  const hide = [...push(str('this')), 0x1c, ...push([...str('_visible'), 5, 0]), 0x4f];
  expect(readActions(new Uint8Array([...hide, 0x07, 0]), 0).actions).toEqual([{ call: 'visible', target: '', value: false }, { call: 'stop', target: '' }]);
  // if (x) { this._visible = false; } stop(); with a test that the reader cannot follow: it leaves the case out
  const s = readActions(new Uint8Array([...push(str('x')), 0x1c, 0x12, 0x9d, 2, 0, hide.length, 0, ...hide, 0x07, 0]), 0);
  expect(s.actions).toEqual([{ call: 'stop', target: '' }]);
  expect(s.opaque).toBe(true);
  // a function definition before it does not count as a branch, and the calls of its body are not frame actions:
  // function f() { stop(); } this._visible = false;
  const fn = [0x9b, 6, 0, 0x66, 0, 0, 0, 1, 0, 0x07];
  expect(readActions(new Uint8Array([...fn, ...hide, 0]), 0).actions).toEqual([{ call: 'visible', target: '', value: false }]);
});

test('AS2: a variable that only a mouse handler writes is undefined in a frame script', () => {
  const str = (s: string) => [0, ...[...s].map((c) => c.charCodeAt(0)), 0];
  const push = (v: number[]) => [0x96, v.length, 0, ...v];
  // this.onRelease = function () { flag = true; }; other = 1;
  const body = [...push([...str('flag'), 5, 1]), 0x1d];
  const names = { frame: new Set<string>(), input: new Set<string>() };
  scriptNames(new Uint8Array([
    ...push(str('this')), 0x1c, ...push(str('onRelease')), 0x9b, 5, 0, 0, 0, 0, body.length, 0, ...body, 0x4f,
    ...push([...str('other'), 7, 1, 0, 0, 0]), 0x1d, 0,
  ]), false, names);
  expect([...names.input]).toEqual(['flag']);
  expect([...names.frame].sort()).toEqual(['onRelease', 'other']);
  // if (flag == true) { nextFrame(); } else { stop(); }
  const test = new Uint8Array([...push(str('flag')), 0x1c, ...push([5, 1]), 0x49, 0x12, 0x9d, 2, 0, 6, 0, 0x04, 0x99, 2, 0, 1, 0, 0x07, 0]);
  const known = readActions(test, 0, names.input);
  expect(known.actions).toEqual([{ call: 'stop', target: '' }]);
  expect(known.opaque).toBe(false);
  // without that knowledge the reader takes neither case
  expect(readActions(test, 0).actions).toEqual([]);
  expect(readActions(test, 0).opaque).toBe(true);
});

/** The constructor code that Flash CS4 writes for one 3D motion tween (values shortened). */
function tweenCode(): Ins[] {
  const I = (op: string, ...args: (number | string)[]): Ins => ({ op, args });
  const str = (s: string) => I('pushstring', JSON.stringify(s));
  const motion = (...body: Ins[]) => [I('getlocal0'), I('getproperty', '__motion_box'), ...body];
  return [
    I('getlocal0'), I('pushscope'),
    I('getlocal0'), I('getproperty', '__motion_box'), I('pushnull'), I('ifne', 100),
    I('getlocal0'), I('findpropstrict', 'fl.motion::MotionBase'), I('constructprop', 'fl.motion::MotionBase', 0), I('initproperty', '__motion_box'),
    ...motion(I('pushbyte', 4), I('setproperty', 'duration')),
    ...motion(I('callpropvoid', 'overrideTargetTransform', 0)),
    ...motion(str('x'), I('pushbyte', 0), I('pushdouble', 2.5), I('newarray', 2), I('callpropvoid', 'addPropertyArray', 2)),
    ...motion(str('z'), I('pushshort', -100), I('dup'), I('pushbyte', 0), I('newarray', 3), I('callpropvoid', 'addPropertyArray', 2)),
    ...motion(str('alphaMultiplier'), I('pushbyte', 0), I('pushdouble', 0.5), I('pushbyte', 1), I('pushbyte', 1), I('newarray', 4), I('callpropvoid', 'addPropertyArray', 2)),
    ...motion(str('flash.filters.GlowFilter'), I('newarray', 1), I('pushbyte', 0), I('newarray', 1), I('pushbyte', -1), I('pushbyte', -1), I('callpropvoid', 'initFilters', 4)),
    ...motion(I('pushbyte', 0), str('blurX'), I('pushbyte', 8), I('newarray', 1), I('pushbyte', -1), I('pushbyte', -1), I('callpropvoid', 'addFilterPropertyArray', 5)),
    ...motion(I('pushbyte', 0), str('knockout'), I('pushtrue'), I('pushfalse'), I('newarray', 2), I('pushbyte', -1), I('pushbyte', -1), I('callpropvoid', 'addFilterPropertyArray', 5)),
    ...motion(I('pushbyte', 0), str('quality'), I('getlex', 'flash.filters::BitmapFilterQuality'), I('getproperty', 'HIGH'), I('newarray', 1), I('pushbyte', -1), I('pushbyte', -1), I('callpropvoid', 'addFilterPropertyArray', 5)),
    I('getlocal0'), I('findpropstrict', 'fl.motion::AnimatorFactory3D'), I('getlocal0'), I('getproperty', '__motion_box'), I('constructprop', 'fl.motion::AnimatorFactory3D', 1), I('initproperty', '__factory_box'),
    I('getlocal0'), I('getproperty', '__factory_box'), I('findpropstrict', 'flash.geom::Point'), I('pushbyte', 19), I('pushdouble', -10.5), I('constructprop', 'flash.geom::Point', 2), I('setproperty', 'transformationPoint'),
    I('getlocal0'), I('findpropstrict', 'Array'), I('pushshort', 256), I('pushdouble', 191.5), I('pushbyte', 0), I('constructprop', 'Array', 3), I('initproperty', '__initial_box'),
    I('getlocal0'), I('getproperty', '__factory_box'), I('getlocal0'), str('box'), I('pushbyte', 0), I('pushtrue'), I('pushshort', 142), I('pushtrue'),
    I('getlocal0'), I('getproperty', '__initial_box'), I('callpropvoid', 'addTargetInfo', 7),
    I('returnvoid'),
  ];
}

test('fl.motion: a CS4 3D tween reads as per-frame values; short arrays repeat their last value', () => {
  const warnings: string[] = [];
  const [m, ...rest] = readMotions(tweenCode(), (s) => warnings.push(s));
  expect(rest).toEqual([]);
  expect(warnings).toEqual([]);
  expect(m!.target).toBe('box');
  expect(m!.start).toBe(142);
  expect(m!.duration).toBe(4);
  expect(m!.x).toEqual([0, 2.5, 2.5, 2.5]);
  expect(m!.z).toEqual([-100, -100, 0, 0]);
  expect(m!.scaleX).toEqual([1, 1, 1, 1]);
  expect(m!.cx!.map((c) => c.am)).toEqual([0, 0.5, 1, 1]);
  expect(m!.initial).toEqual([256, 191.5, 0]);
  expect(m!.point).toEqual([19, -10.5]);
  // a false value of a boolean array keeps the value before it
  expect(m!.filters!.map((f) => f[0])).toEqual([0, 1, 2, 3].map(() => ({
    type: 'glow', color: [255, 0, 0, 255], blurX: 8, blurY: 6, strength: 2, inner: false, knockout: true, passes: 3,
  })));
});
