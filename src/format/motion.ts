// Motion tweens of Flash CS4 and later ("Export3D"): the constructor of a timeline class builds fl.motion MotionBase
// objects from literal per-frame arrays and hands them to an AnimatorFactory3D with the instance name of the target.
// This module reads those constants statically: a small stack walk over the constructor bytecode that knows only
// constants, arrays, `new` and property writes. Nothing runs. The semantics follow the fl.motion classes that Flash
// compiles into the movie (MotionBase.addPropertyArray, initFilters, addFilterPropertyArray, Animator3D.setTime3D,
// AnimatorBase.processCurrentFrame).
import type { ColorTransform, Rgba } from './reader.ts';
import type { Filter } from './timeline.ts';
import { local, type Ins } from './abc.ts';

/** A motion tween of one named instance on the timeline of the class that builds it. Every array holds one value
 *  per frame of the tween. Lengths in px, angles in degrees. */
export interface Motion {
  /** Instance name of the target (a child of the timeline). */
  target: string;
  /** 0-based frame of the timeline that shows tween frame 0. */
  start: number;
  duration: number;
  x: number[];
  y: number[];
  z: number[];
  scaleX: number[];
  scaleY: number[];
  skewX: number[];
  skewY: number[];
  rotationX: number[];
  rotationY: number[];
  rotationZ: number[];
  /** The colour transform per frame; absent when the tween sets no colour. */
  cx?: ColorTransform[];
  /** The filters per frame; absent when the tween sets none. */
  filters?: Filter[][];
  /** Position of the target's registration point at tween frame 0 (px, parent space). */
  initial?: [number, number, number];
  /** The transformation point (px, the target's own space) and its z. */
  point: [number, number];
  pointZ: number;
}

/** The perspective projection of the root (`root.transform.perspectiveProjection`). Centre in stage px. */
export interface Projection { fov: number; center: [number, number] }

type V = number | string | boolean | null | undefined | V[] | Obj;
interface Obj { cls: string; args: V[]; fields: Record<string, V>; calls: { name: string; args: V[] }[] }

const obj = (cls: string, args: V[] = []): Obj => ({ cls, args, fields: {}, calls: [] });
const isObj = (v: V): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const QUALITY: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3 };
const NO_STACK: Record<string, true> = {
  label: true, nop: true, jump: true, debug: true, debugline: true, debugfile: true, kill: true, coerce: true, coerce_a: true,
  coerce_s: true, convert_d: true, convert_i: true, convert_u: true, convert_b: true, convert_s: true, convert_o: true, popscope: true,
};
const POP1: Record<string, true> = { iftrue: true, iffalse: true, pop: true, pushscope: true, setlocal: true, setlocal0: true, setlocal1: true, setlocal2: true, setlocal3: true };
const POP2: Record<string, true> = {
  ifeq: true, ifne: true, iflt: true, ifle: true, ifgt: true, ifge: true, ifstricteq: true, ifstrictne: true, ifnlt: true, ifnle: true, ifngt: true, ifnge: true,
};

/**
 * Walks `code` (a constructor) once, straight through (branches are not taken: the `if (field == null)` guards of the
 * generated code hold on the first run), and returns the `this` object with the fields it set. Stops at the first
 * instruction outside the known subset.
 */
function walk(code: Ins[]): { self: Obj; stopped?: string } {
  const self = obj('this');
  const st: V[] = [];
  const pop = (): V => st.pop();
  const popN = (n: number): V[] => (n ? st.splice(st.length - n, n) : []);
  for (const i of code) {
    const a0 = i.args[0], n = Number(i.args[1] ?? 0);
    if (NO_STACK[i.op]) continue;
    if (POP1[i.op]) { pop(); continue; }
    if (POP2[i.op]) { pop(); pop(); continue; }
    switch (i.op) {
      case 'getlocal0': st.push(self); break;
      case 'getlocal': case 'getlocal1': case 'getlocal2': case 'getlocal3': st.push(undefined); break;
      case 'pushbyte': case 'pushshort': case 'pushint': case 'pushuint': case 'pushdouble': st.push(Number(a0)); break;
      case 'pushstring': st.push(JSON.parse(String(a0)) as string); break;
      case 'pushtrue': st.push(true); break;
      case 'pushfalse': st.push(false); break;
      case 'pushnull': st.push(null); break;
      case 'pushundefined': st.push(undefined); break;
      case 'pushnan': st.push(NaN); break;
      case 'dup': st.push(st[st.length - 1]); break;
      case 'swap': { const b = pop(), a = pop(); st.push(b, a); break; }
      case 'negate': { const v = pop(); st.push(typeof v === 'number' ? -v : undefined); break; }
      case 'newarray': st.push(popN(Number(a0))); break;
      case 'newobject': popN(2 * Number(a0)); st.push(obj('Object')); break;
      case 'findpropstrict': case 'findproperty': st.push(obj(`find:${a0}`)); break;
      case 'getlex': st.push(obj(`lex:${a0}`)); break;
      case 'getproperty': {
        const o = pop();
        if (!isObj(o)) st.push(undefined);
        else if (o.cls === 'lex:flash.filters::BitmapFilterQuality') st.push(QUALITY[local(a0)]);
        else st.push(o.fields[local(a0)]);
        break;
      }
      case 'setproperty': case 'initproperty': {
        const v = pop(), o = pop();
        if (isObj(o)) o.fields[local(a0)] = v;
        break;
      }
      case 'constructsuper': popN(Number(a0)); pop(); break;
      case 'constructprop': { const args = popN(n); pop(); st.push(local(a0) === 'Array' && n !== 1 ? args : obj(String(a0), args)); break; }
      case 'callpropvoid': case 'callproperty': case 'callproplex': {
        const args = popN(n), o = pop();
        if (isObj(o)) o.calls.push({ name: local(a0), args });
        if (i.op !== 'callpropvoid') st.push(undefined);
        break;
      }
      case 'returnvoid': return { self };
      default: return { self, stopped: i.op };
    }
  }
  return { self };
}

const num = (v: V, d: number): number => (typeof v === 'number' && !Number.isNaN(v) ? v : d);

/** The per-frame values of one property array, as MotionBase.addPropertyArray stores them: frames `start`..`end - 1`
 *  take the values in order and repeat the last one; a non-numeric array skips false values. */
function spread(values: V[], start: number, end: number, into: V[]) {
  const numeric = typeof values[0] === 'number';
  let prev: V = null;
  for (let f = start; f < end; f++) {
    let v: V = prev;
    const k = f - start;
    if (k < values.length && (numeric || values[k])) v = values[k];
    into[f] = v;
    prev = v;
  }
}

const rgba = (color: number, alpha: number): Rgba => [(color >> 16) & 255, (color >> 8) & 255, color & 255, Math.round(alpha * 255)];

/** A filter of the swfkit model from the properties of an AS3 filter object (defaults of its constructor). */
function filterOf(cls: string, p: Record<string, V>): Filter | null {
  const q = (d: number) => num(p.quality, d);
  switch (cls) {
    case 'flash.filters.GlowFilter':
      return {
        type: 'glow', color: rgba(num(p.color, 0xff0000), num(p.alpha, 1)), blurX: num(p.blurX, 6), blurY: num(p.blurY, 6),
        strength: num(p.strength, 2), inner: !!p.inner, knockout: !!p.knockout, passes: q(1),
      };
    case 'flash.filters.DropShadowFilter':
      return {
        type: 'dropShadow', color: rgba(num(p.color, 0), num(p.alpha, 1)), blurX: num(p.blurX, 4), blurY: num(p.blurY, 4),
        angle: (num(p.angle, 45) * Math.PI) / 180, distance: num(p.distance, 4), strength: num(p.strength, 1), inner: !!p.inner,
        knockout: !!p.knockout, hideObject: !!p.hideObject, passes: q(1),
      };
    case 'flash.filters.BlurFilter':
      return { type: 'blur', blurX: num(p.blurX, 4), blurY: num(p.blurY, 4), passes: q(1) };
    default: return null;
  }
}

const PROPS = ['x', 'y', 'z', 'scaleX', 'scaleY', 'skewX', 'skewY', 'rotationX', 'rotationY', 'rotationZ'] as const;
const DEFAULT: Record<(typeof PROPS)[number], number> = { x: 0, y: 0, z: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, rotationX: 0, rotationY: 0, rotationZ: 0 };
const CX: Record<string, keyof ColorTransform> = {
  redMultiplier: 'rm', greenMultiplier: 'gm', blueMultiplier: 'bm', alphaMultiplier: 'am', redOffset: 'ra', greenOffset: 'ga', blueOffset: 'ba', alphaOffset: 'aa',
};

/** The motion of one MotionBase object, aimed at `target` from frame `start`. */
function motionOf(m: Obj, target: string, start: number, initial: V, point: V, pointZ: V, warn: (s: string) => void): Motion {
  let duration = num(m.fields.duration, 0);
  for (const c of m.calls) {
    const values = c.name === 'addPropertyArray' ? c.args[1] : c.name === 'addFilterPropertyArray' ? c.args[2] : undefined;
    if (Array.isArray(values)) duration = Math.max(duration, values.length);
  }
  const override = m.calls.some((c) => c.name === 'overrideTargetTransform');
  const props: Record<string, V[]> = {};
  const filterClasses: string[] = [];
  const filterProps: Record<string, V>[][] = [];
  const range = (s: V, e: V): [number, number] => (num(s, -1) === -1 || num(e, -1) === -1 ? [0, duration] : [num(s, 0), num(e, duration)]);
  for (const c of m.calls) {
    if (c.name === 'addPropertyArray') {
      const name = String(c.args[0]), values = c.args[1];
      if (!Array.isArray(values)) continue;
      let vals = values;
      if (!override && typeof values[0] === 'number') {
        const first = values[0];
        if (name === 'scaleX' || name === 'scaleY') vals = values.map((v) => (first === 0 ? num(v, 0) + 1 : num(v, 0) / first));
        else if (/^(skew|rotation)/.test(name)) vals = values.map((v) => num(v, 0) - first);
      }
      const [s, e] = range(c.args[2], c.args[3]);
      spread(vals, s, e, (props[name] ??= []));
    } else if (c.name === 'initFilters') {
      const classes = c.args[0];
      if (!Array.isArray(classes)) continue;
      for (const cls of classes) {
        filterClasses.push(String(cls));
        filterProps.push(Array.from({ length: duration }, () => ({})));
      }
    } else if (c.name === 'addFilterPropertyArray') {
      const k = num(c.args[0], -1), name = String(c.args[1]), values = c.args[2];
      if (!filterProps[k] || !Array.isArray(values)) continue;
      const [s, e] = range(c.args[3], c.args[4]);
      const per: V[] = [];
      spread(values, s, e, per);
      per.forEach((v, f) => { if (filterProps[k]![f]) filterProps[k]![f]![name] = v; });
    } else if (c.name !== 'overrideTargetTransform') warn(`fl.motion: MotionBase.${c.name} is not read`);
  }
  const frames = (name: (typeof PROPS)[number]) => Array.from({ length: duration }, (_, f) => num(props[name]?.[f], DEFAULT[name]));
  const out: Motion = {
    target, start, duration,
    x: frames('x'), y: frames('y'), z: frames('z'), scaleX: frames('scaleX'), scaleY: frames('scaleY'), skewX: frames('skewX'),
    skewY: frames('skewY'), rotationX: frames('rotationX'), rotationY: frames('rotationY'), rotationZ: frames('rotationZ'),
    point: isObj(point) ? [num(point.args[0], 0), num(point.args[1], 0)] : [0.5, 0.5],
    pointZ: num(pointZ, 0),
  };
  const cxNames = Object.keys(props).filter((p) => CX[p]);
  if (cxNames.length) {
    out.cx = Array.from({ length: duration }, (_, f) => {
      const t: ColorTransform = { rm: 1, gm: 1, bm: 1, am: 1, ra: 0, ga: 0, ba: 0, aa: 0 };
      for (const p of cxNames) t[CX[p]!] = num(props[p]![f], t[CX[p]!]);
      return t;
    });
  }
  for (const p of Object.keys(props)) if (!(p in DEFAULT) && !CX[p] && p !== 'blendMode') warn(`fl.motion: property ${p} is not read`);
  if (props.blendMode?.some((b) => b !== 'normal' && b !== null)) warn('fl.motion: tween blend modes are not read');
  if (filterClasses.length) {
    out.filters = Array.from({ length: duration }, (_, f) => filterClasses.flatMap((cls, k) => {
      const fl = filterOf(cls, filterProps[k]![f]!);
      if (!fl) warn(`fl.motion: filter ${cls} is not read`);
      return fl ? [fl] : [];
    }));
  }
  if (Array.isArray(initial) && initial.length === 3) out.initial = [num(initial[0], 0), num(initial[1], 0), num(initial[2], 0)];
  return out;
}

/** The motion tweens that constructor `code` of a timeline class builds. `warn` gets what it cannot read. */
export function readMotions(code: Ins[], warn: (s: string) => void): Motion[] {
  if (!code.some((i) => i.op === 'callpropvoid' && local(i.args[0]) === 'addTargetInfo')) return [];
  const { self, stopped } = walk(code);
  if (stopped) warn(`fl.motion: the constructor walk stopped at ${stopped}`);
  const out: Motion[] = [];
  for (const f of Object.values(self.fields)) {
    if (!isObj(f) || !/AnimatorFactory/.test(f.cls)) continue;
    const m = f.args[0];
    if (!isObj(m)) continue;
    if (local(f.cls) !== 'AnimatorFactory3D') { warn(`fl.motion: ${f.cls} is not read`); continue; }
    for (const c of f.calls) {
      if (c.name !== 'addTargetInfo') continue;
      const [parent, name, , , startFrame, useCurrent, initial] = c.args;
      if (parent !== self || typeof name !== 'string' || useCurrent !== true) { warn(`fl.motion: a target that is not a named child with useCurrentFrame is not read`); continue; }
      out.push(motionOf(m, name, num(startFrame, 0), initial, f.fields.transformationPoint, f.fields.transformationPointZ, warn));
    }
  }
  return out;
}

/** The root projection that `code` sets (`root.transform.perspectiveProjection.fieldOfView` and `projectionCenter`). */
export function readProjection(code: Ins[]): Partial<Projection> {
  const out: Partial<Projection> = {};
  for (let k = 0; k < code.length; k++) {
    const i = code[k]!;
    if (i.op !== 'setproperty') continue;
    const name = local(i.args[0]);
    // the chain starts with getlex root, getproperty transform, getproperty perspectiveProjection
    const chain = code.slice(Math.max(0, k - 8), k).map((x) => `${x.op} ${local(x.args[0])}`);
    if (!chain.includes('getproperty perspectiveProjection') || !chain.includes('getlex root')) continue;
    if (name === 'fieldOfView' && /^push/.test(code[k - 1]!.op)) out.fov = Number(code[k - 1]!.args[0]);
    if (name === 'projectionCenter' && code[k - 1]!.op === 'constructprop' && /^push/.test(code[k - 2]!.op) && /^push/.test(code[k - 3]!.op)) {
      out.center = [Number(code[k - 3]!.args[0]), Number(code[k - 2]!.args[0])];
    }
  }
  return out;
}
