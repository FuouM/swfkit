// Static inspection of AS3 bytecode (DoABC). swfkit never runs ActionScript: it reads the ABC file as data, finds the frame
// scripts of each class (addFrameScript in the constructor) and names the timeline calls in them (stop, play,
// gotoAndPlay, gotoAndStop with constant arguments). Every other instruction makes the script `opaque`: the
// listing goes into the movie record, so a human or an agent can decide what it does.
import { Reader, SwfError } from './reader.ts';
import { readMotions, readProjection, type Motion, type Projection } from './motion.ts';

/** A timeline call that the frame script makes. `target` is the property path the call is on ('' = this clip). */
export interface TimelineCall {
  call: 'stop' | 'play' | 'gotoAndPlay' | 'gotoAndStop' | 'nextFrame' | 'prevFrame';
  target: string;
  /** The frame (1-based number) or label argument. */
  frame?: number | string;
  scene?: string;
}

/** A choice by chance (AS1/AS2 `random(n) == eq`): `hit` runs when the whole number 0..n-1 is `eq`, else `miss`. */
export interface RandomBranch { call: 'random'; target: ''; n: number; eq: number; hit: ScriptAction[]; miss: ScriptAction[] }

/** The script sets `_visible` of the clip (AS1/AS2 `this._visible = value`, before the first branch of the script). */
export interface VisibleSet { call: 'visible'; target: ''; value: boolean }

export type ScriptAction = TimelineCall | RandomBranch | VisibleSet;

export interface FrameScript {
  /** 0-based frame of the class's timeline. */
  frame: number;
  method: string;
  actions: ScriptAction[];
  /** True when the script does more than the calls in `actions`. */
  opaque: boolean;
  /** One instruction per line. */
  code: string[];
}

export interface AbcClass {
  name: string;
  base: string;
  frameScripts: FrameScript[];
  /** The fl.motion tweens that the constructor builds on the class's timeline. */
  motions: Motion[];
  /** The root projection that a method of the class sets. */
  projection: Partial<Projection>;
  warnings: string[];
}

export interface AbcSummary {
  name: string;
  classes: AbcClass[];
}

interface Pool {
  ints: number[];
  uints: number[];
  doubles: number[];
  strings: string[];
  ns: string[];
  multinames: string[];
}

/** One instruction of a method body (names and constants resolved). */
export interface Ins { op: string; args: (number | string)[] }

/** The local part of a qualified name (`flash.display::MovieClip` gives `MovieClip`). */
export function local(n: string | number | undefined): string {
  return String(n).replace(/^.*::/, '');
}

function u30(r: Reader): number { return r.encU32(); }

function readPool(r: Reader): Pool {
  const p: Pool = { ints: [0], uints: [0], doubles: [NaN], strings: [''], ns: [''], multinames: [''] };
  let n = u30(r);
  for (let i = 1; i < n; i++) p.ints.push(u30(r) | 0);
  n = u30(r);
  for (let i = 1; i < n; i++) p.uints.push(u30(r));
  n = u30(r);
  for (let i = 1; i < n; i++) p.doubles.push(r.f64());
  n = u30(r);
  for (let i = 1; i < n; i++) p.strings.push(new TextDecoder('utf-8').decode(r.bytesN(u30(r))));
  n = u30(r);
  for (let i = 1; i < n; i++) { r.u8(); p.ns.push(p.strings[u30(r)] ?? ''); }
  n = u30(r);
  for (let i = 1; i < n; i++) { const c = u30(r); for (let k = 0; k < c; k++) u30(r); }
  n = u30(r);
  for (let i = 1; i < n; i++) {
    const kind = r.u8();
    switch (kind) {
      case 0x07: case 0x0d: { const ns = p.ns[u30(r)] ?? ''; const name = p.strings[u30(r)] ?? ''; p.multinames.push(ns ? `${ns}::${name}` : name); break; }
      case 0x0f: case 0x10: p.multinames.push(p.strings[u30(r)] ?? ''); break;
      case 0x11: case 0x12: p.multinames.push('[rt]'); break;
      case 0x09: case 0x0e: { const name = p.strings[u30(r)] ?? ''; u30(r); p.multinames.push(name); break; }
      case 0x1b: case 0x1c: u30(r); p.multinames.push('[late]'); break;
      case 0x1d: { const q = u30(r); const c = u30(r); for (let k = 0; k < c; k++) u30(r); p.multinames.push(`${p.multinames[q] ?? '?'}.<>`); break; }
      default: throw new SwfError(`ABC: unknown multiname kind 0x${kind.toString(16)}`);
    }
  }
  return p;
}

interface Trait { name: string; kind: number; method?: number }

function readTraits(r: Reader, pool: Pool): Trait[] {
  const n = u30(r);
  const out: Trait[] = [];
  for (let i = 0; i < n; i++) {
    const name = pool.multinames[u30(r)] ?? '';
    const kb = r.u8();
    const kind = kb & 0x0f;
    const t: Trait = { name, kind };
    if (kind === 0 || kind === 6) { u30(r); u30(r); const v = u30(r); if (v) r.u8(); }
    else if (kind === 4) { u30(r); u30(r); }
    else if (kind === 1 || kind === 2 || kind === 3 || kind === 5) { u30(r); t.method = u30(r); }
    else throw new SwfError(`ABC: unknown trait kind ${kind}`);
    if (kb & 0x40) { const c = u30(r); for (let k = 0; k < c; k++) u30(r); }
    out.push(t);
  }
  return out;
}

// operand shapes: u = u30, b = signed byte, B = unsigned byte, s = s24, L = lookupswitch, D = debug
const OPS: Record<number, [string, string]> = {
  0x01: ['bkpt', ''], 0x02: ['nop', ''], 0x03: ['throw', ''], 0x04: ['getsuper', 'u'], 0x05: ['setsuper', 'u'], 0x06: ['dxns', 'u'],
  0x07: ['dxnslate', ''], 0x08: ['kill', 'u'], 0x09: ['label', ''], 0x0c: ['ifnlt', 's'], 0x0d: ['ifnle', 's'], 0x0e: ['ifngt', 's'],
  0x0f: ['ifnge', 's'], 0x10: ['jump', 's'], 0x11: ['iftrue', 's'], 0x12: ['iffalse', 's'], 0x13: ['ifeq', 's'], 0x14: ['ifne', 's'],
  0x15: ['iflt', 's'], 0x16: ['ifle', 's'], 0x17: ['ifgt', 's'], 0x18: ['ifge', 's'], 0x19: ['ifstricteq', 's'], 0x1a: ['ifstrictne', 's'],
  0x1b: ['lookupswitch', 'L'], 0x1c: ['pushwith', ''], 0x1d: ['popscope', ''], 0x1e: ['nextname', ''], 0x1f: ['hasnext', ''],
  0x20: ['pushnull', ''], 0x21: ['pushundefined', ''], 0x23: ['nextvalue', ''], 0x24: ['pushbyte', 'b'], 0x25: ['pushshort', 'u'],
  0x26: ['pushtrue', ''], 0x27: ['pushfalse', ''], 0x28: ['pushnan', ''], 0x29: ['pop', ''], 0x2a: ['dup', ''], 0x2b: ['swap', ''],
  0x2c: ['pushstring', 'u'], 0x2d: ['pushint', 'u'], 0x2e: ['pushuint', 'u'], 0x2f: ['pushdouble', 'u'], 0x30: ['pushscope', ''],
  0x31: ['pushnamespace', 'u'], 0x32: ['hasnext2', 'uu'], 0x40: ['newfunction', 'u'], 0x41: ['call', 'u'], 0x42: ['construct', 'u'],
  0x43: ['callmethod', 'uu'], 0x44: ['callstatic', 'uu'], 0x45: ['callsuper', 'uu'], 0x46: ['callproperty', 'uu'], 0x47: ['returnvoid', ''],
  0x48: ['returnvalue', ''], 0x49: ['constructsuper', 'u'], 0x4a: ['constructprop', 'uu'], 0x4c: ['callproplex', 'uu'],
  0x4e: ['callsupervoid', 'uu'], 0x4f: ['callpropvoid', 'uu'], 0x53: ['applytype', 'u'], 0x55: ['newobject', 'u'], 0x56: ['newarray', 'u'],
  0x57: ['newactivation', ''], 0x58: ['newclass', 'u'], 0x59: ['getdescendants', 'u'], 0x5a: ['newcatch', 'u'], 0x5d: ['findpropstrict', 'u'],
  0x5e: ['findproperty', 'u'], 0x5f: ['finddef', 'u'], 0x60: ['getlex', 'u'], 0x61: ['setproperty', 'u'], 0x62: ['getlocal', 'u'],
  0x63: ['setlocal', 'u'], 0x64: ['getglobalscope', ''], 0x65: ['getscopeobject', 'B'], 0x66: ['getproperty', 'u'], 0x68: ['initproperty', 'u'],
  0x6a: ['deleteproperty', 'u'], 0x6c: ['getslot', 'u'], 0x6d: ['setslot', 'u'], 0x6e: ['getglobalslot', 'u'], 0x6f: ['setglobalslot', 'u'],
  0x70: ['convert_s', ''], 0x71: ['esc_xelem', ''], 0x72: ['esc_xattr', ''], 0x73: ['convert_i', ''], 0x74: ['convert_u', ''], 0x75: ['convert_d', ''],
  0x76: ['convert_b', ''], 0x77: ['convert_o', ''], 0x78: ['checkfilter', ''], 0x80: ['coerce', 'u'], 0x82: ['coerce_a', ''], 0x85: ['coerce_s', ''],
  0x86: ['astype', 'u'], 0x87: ['astypelate', ''], 0x90: ['negate', ''], 0x91: ['increment', ''], 0x92: ['inclocal', 'u'], 0x93: ['decrement', ''],
  0x94: ['declocal', 'u'], 0x95: ['typeof', ''], 0x96: ['not', ''], 0x97: ['bitnot', ''], 0xa0: ['add', ''], 0xa1: ['subtract', ''],
  0xa2: ['multiply', ''], 0xa3: ['divide', ''], 0xa4: ['modulo', ''], 0xa5: ['lshift', ''], 0xa6: ['rshift', ''], 0xa7: ['urshift', ''],
  0xa8: ['bitand', ''], 0xa9: ['bitor', ''], 0xaa: ['bitxor', ''], 0xab: ['equals', ''], 0xac: ['strictequals', ''], 0xad: ['lessthan', ''],
  0xae: ['lessequals', ''], 0xaf: ['greaterthan', ''], 0xb0: ['greaterequals', ''], 0xb1: ['instanceof', ''], 0xb2: ['istype', 'u'],
  0xb3: ['istypelate', ''], 0xb4: ['in', ''], 0xc0: ['increment_i', ''], 0xc1: ['decrement_i', ''], 0xc2: ['inclocal_i', 'u'],
  0xc3: ['declocal_i', 'u'], 0xc4: ['negate_i', ''], 0xc5: ['add_i', ''], 0xc6: ['subtract_i', ''], 0xc7: ['multiply_i', ''],
  0xd0: ['getlocal0', ''], 0xd1: ['getlocal1', ''], 0xd2: ['getlocal2', ''], 0xd3: ['getlocal3', ''], 0xd4: ['setlocal0', ''],
  0xd5: ['setlocal1', ''], 0xd6: ['setlocal2', ''], 0xd7: ['setlocal3', ''], 0xef: ['debug', 'D'], 0xf0: ['debugline', 'u'],
  0xf1: ['debugfile', 'u'], 0xf2: ['bkptline', 'u'], 0xf3: ['timestamp', ''],
};

/** Lists the instructions of one method body. Names and constants are resolved from the pool. */
function disassemble(code: Uint8Array, pool: Pool): Ins[] {
  const r = new Reader(code);
  const out: Ins[] = [];
  while (r.left) {
    const at = r.pos;
    const b = r.u8();
    const def = OPS[b];
    if (!def) throw new SwfError(`ABC: unknown opcode 0x${b.toString(16)} at ${at}`);
    const [op, shape] = def;
    const args: (number | string)[] = [];
    const s24 = () => { const v = r.u8() | (r.u8() << 8) | (r.u8() << 16); return v & 0x800000 ? v - 0x1000000 : v; };
    for (const k of shape) {
      if (k === 'u') args.push(u30(r));
      else if (k === 'b') { const v = r.u8(); args.push(v > 127 ? v - 256 : v); }
      else if (k === 'B') args.push(r.u8());
      else if (k === 's') args.push(s24());
      else if (k === 'L') { args.push(s24()); const c = u30(r); for (let i = 0; i <= c; i++) args.push(s24()); }
      else if (k === 'D') { r.u8(); u30(r); r.u8(); u30(r); }
    }
    // resolve names and constants for reading
    if (['getsuper', 'setsuper', 'findpropstrict', 'findproperty', 'finddef', 'getlex', 'setproperty', 'getproperty', 'initproperty',
      'deleteproperty', 'coerce', 'astype', 'istype', 'getdescendants', 'callproperty', 'callpropvoid', 'callproplex', 'constructprop',
      'callsuper', 'callsupervoid'].includes(op)) args[0] = pool.multinames[args[0] as number] ?? `?${args[0]}`;
    else if (op === 'pushstring' || op === 'debugfile') args[0] = JSON.stringify(pool.strings[args[0] as number] ?? '');
    else if (op === 'pushint') args[0] = pool.ints[args[0] as number] ?? 0;
    else if (op === 'pushshort') args[0] = (args[0] as number) | 0;
    else if (op === 'pushuint') args[0] = pool.uints[args[0] as number] ?? 0;
    else if (op === 'pushdouble') args[0] = pool.doubles[args[0] as number] ?? NaN;
    out.push({ op, args });
  }
  return out;
}

const NOISE: Record<string, true> = { getlocal0: true, pushscope: true, returnvoid: true, debug: true, debugline: true, debugfile: true, nop: true, label: true };
const CALLS: Record<string, true> = { stop: true, play: true, gotoAndPlay: true, gotoAndStop: true, nextFrame: true, prevFrame: true };

/** Reads the timeline calls of a frame script. Any instruction outside that pattern makes it opaque. */
function frameActions(code: Ins[]): { actions: TimelineCall[]; opaque: boolean } {
  const actions: TimelineCall[] = [];
  let opaque = false;
  let path: string[] = [];
  let args: (number | string)[] = [];
  for (const i of code) {
    if (NOISE[i.op]) continue;
    if (i.op === 'findpropstrict' || i.op === 'findproperty') { path = []; args = []; continue; }
    if (i.op === 'getproperty' || i.op === 'getlex') { path.push(local(i.args[0])); continue; }
    if (i.op === 'pushbyte' || i.op === 'pushshort' || i.op === 'pushint' || i.op === 'pushuint' || i.op === 'pushdouble') { args.push(Number(i.args[0])); continue; }
    if (i.op === 'pushstring') { args.push(JSON.parse(String(i.args[0])) as string); continue; }
    if (i.op === 'callpropvoid' || i.op === 'callproperty') {
      const name = local(i.args[0]);
      if (CALLS[name] && Number(i.args[1]) === args.length) {
        const a: TimelineCall = { call: name as TimelineCall['call'], target: path.join('.') };
        if (args.length >= 1) a.frame = args[0]!;
        if (args.length >= 2) a.scene = String(args[1]);
        actions.push(a);
      } else opaque = true;
      if (i.op === 'callproperty') opaque = true;
      path = []; args = [];
      continue;
    }
    if (i.op === 'pop') continue;
    opaque = true;
  }
  return { actions, opaque };
}

/** The parts of one DoABC tag body (flags u32, name, ABC file) that swfkit reads. */
interface Abc {
  name: string;
  pool: Pool;
  inst: { name: string; base: string; iinit: number; traits: Trait[] }[];
  /** The static traits of each class, in the order of `inst`. */
  statics: Trait[][];
  /** Method index to its body. */
  bodies: Map<number, Uint8Array>;
}

function parseAbc(body: Uint8Array): Abc {
  const r = new Reader(body);
  r.u32();
  const name = r.string();
  r.u16(); r.u16(); // minor, major version
  const pool = readPool(r);
  const methods = u30(r);
  for (let i = 0; i < methods; i++) {
    const pc = u30(r);
    u30(r);
    for (let k = 0; k < pc; k++) u30(r);
    u30(r); // name
    const flags = r.u8();
    if (flags & 0x08) { const oc = u30(r); for (let k = 0; k < oc; k++) { u30(r); r.u8(); } }
    if (flags & 0x80) for (let k = 0; k < pc; k++) u30(r);
  }
  const metas = u30(r);
  for (let i = 0; i < metas; i++) { u30(r); const c = u30(r); for (let k = 0; k < c * 2; k++) u30(r); }
  const nc = u30(r);
  const inst: Abc['inst'] = [];
  for (let i = 0; i < nc; i++) {
    const cname = pool.multinames[u30(r)] ?? '';
    const base = pool.multinames[u30(r)] ?? '';
    const flags = r.u8();
    if (flags & 0x08) u30(r);
    const ni = u30(r);
    for (let k = 0; k < ni; k++) u30(r);
    const iinit = u30(r);
    inst.push({ name: cname, base, iinit, traits: readTraits(r, pool) });
  }
  const statics: Trait[][] = [];
  for (let i = 0; i < nc; i++) { u30(r); statics.push(readTraits(r, pool)); }
  const ns = u30(r);
  for (let i = 0; i < ns; i++) { u30(r); readTraits(r, pool); }
  const bodies = new Map<number, Uint8Array>();
  const nb = u30(r);
  for (let i = 0; i < nb; i++) {
    const m = u30(r);
    u30(r); u30(r); u30(r); u30(r);
    bodies.set(m, r.bytesN(u30(r)));
    const ne = u30(r);
    for (let k = 0; k < ne * 5; k++) u30(r);
    readTraits(r, pool);
  }
  return { name, pool, inst, statics, bodies };
}

/** One instruction per line. */
function listing(code: Ins[]): string[] {
  return code.map((i) => (i.args.length ? `${i.op} ${i.args.join(', ')}` : i.op));
}

/** The frame scripts that constructor `code` of class `c` adds: addFrameScript(frame, this.method, frame,
 *  this.method, ...), pairs of a number push and a getproperty. */
function frameScripts(abc: Abc, c: Abc['inst'][number], code: Ins[]): FrameScript[] {
  const out: FrameScript[] = [];
  for (let k = 0; k < code.length; k++) {
    const i = code[k]!;
    if (i.op !== 'callpropvoid' || local(i.args[0]) !== 'addFrameScript') continue;
    const pairs: { frame: number; method: string }[] = [];
    const want = Number(i.args[1]) / 2;
    for (let j = k - 1; j >= 0 && (pairs.length < want || pairs[0]!.frame < 0); j--) {
      const p = code[j]!;
      if (p.op === 'getproperty') { if (pairs.length < want) pairs.unshift({ frame: -1, method: local(p.args[0]) }); }
      else if (/^push(byte|short|int|uint)$/.test(p.op) && pairs[0] && pairs[0].frame < 0) pairs[0].frame = Number(p.args[0]);
    }
    for (const p of pairs) {
      const trait = c.traits.find((t) => local(t.name) === p.method && t.method !== undefined);
      const body = trait ? abc.bodies.get(trait.method!) : undefined;
      const fcode = body ? disassemble(body, abc.pool) : [];
      const { actions, opaque } = body ? frameActions(fcode) : { actions: [], opaque: true };
      out.push({ frame: p.frame, method: p.method, actions, opaque, code: listing(fcode) });
    }
  }
  return out;
}

/** Reads one DoABC tag body (flags u32, name, ABC file). */
export function readAbc(body: Uint8Array): AbcSummary {
  const abc = parseAbc(body);
  const classes: AbcClass[] = [];
  for (const c of abc.inst) {
    const ctor = abc.bodies.get(c.iinit);
    const scripts: FrameScript[] = [];
    const motions: Motion[] = [], warnings: string[] = [];
    let projection: Partial<Projection> = {};
    for (const t of c.traits) {
      const b = t.method !== undefined ? abc.bodies.get(t.method) : undefined;
      if (b) projection = { ...projection, ...readProjection(disassemble(b, abc.pool)) };
    }
    if (ctor) {
      const code = disassemble(ctor, abc.pool);
      motions.push(...readMotions(code, (s) => warnings.push(`${c.name}: ${s}`)));
      scripts.push(...frameScripts(abc, c, code));
    }
    scripts.sort((a, b) => a.frame - b.frame);
    classes.push({ name: c.name, base: c.base, frameScripts: scripts, motions, projection, warnings });
  }
  return { name: abc.name, classes };
}

/** The listing of every method of every class of one DoABC tag body: `<class>/<method>` (`<class>/` is the
 *  constructor, `static `, `get ` and `set ` prefix the method name) to one instruction per line. For reading
 *  bytecode statically; nothing runs. */
export function readAbcCode(body: Uint8Array): Record<string, string[]> {
  const abc = parseAbc(body);
  const text = (code: Uint8Array) => listing(disassemble(code, abc.pool));
  const out: Record<string, string[]> = {};
  const PREFIX: Record<number, string> = { 2: 'get ', 3: 'set ' };
  abc.inst.forEach((c, n) => {
    const ctor = abc.bodies.get(c.iinit);
    if (ctor) out[`${c.name}/`] = text(ctor);
    const add = (t: Trait, pre: string) => {
      const b = t.method !== undefined ? abc.bodies.get(t.method) : undefined;
      if (b) out[`${c.name}/${pre}${PREFIX[t.kind] ?? ''}${local(t.name)}`] = text(b);
    };
    for (const t of c.traits) add(t, '');
    for (const t of abc.statics[n]!) add(t, 'static ');
  });
  return out;
}
