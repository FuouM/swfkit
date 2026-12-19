// Static reading of AS1/AS2 frame actions (DoAction). swfkit never runs them: it names the timeline actions (stop, play,
// gotoAndStop/Play, nextFrame, prevFrame, tellTarget on a named child, and the same calls as methods of `this`, such
// as `this.stop()`), a choice between timeline actions by `random(n) == k`, and `this._visible = <boolean>` before the
// first branch of the script. It marks every other action as opaque, with the action names in `code` for a human or
// an agent.
import { Reader, SwfError } from './reader.ts';
import type { FrameScript, ScriptAction, TimelineCall } from './abc.ts';

/** Actions after which the script is no longer one straight run: if, jump, with, return, the waits for a frame, try
 *  and throw. */
const BRANCHES = new Set([0x9d, 0x99, 0x94, 0x3e, 0x8a, 0x8d, 0x8f, 0x2a]);

const NAMES: Record<number, string> = {
  0x04: 'nextFrame', 0x05: 'prevFrame', 0x06: 'play', 0x07: 'stop', 0x08: 'toggleQuality', 0x09: 'stopSounds',
  0x81: 'gotoFrame', 0x83: 'getURL', 0x8a: 'waitForFrame', 0x8b: 'setTarget', 0x8c: 'gotoLabel', 0x96: 'push', 0x17: 'pop',
  0x1c: 'getVariable', 0x1d: 'setVariable', 0x9f: 'gotoFrame2', 0x9a: 'getURL2', 0x99: 'jump', 0x9d: 'if', 0x9e: 'call',
  0x3d: 'callFunction', 0x52: 'callMethod', 0x9b: 'defineFunction', 0x8e: 'defineFunction2', 0x88: 'constantPool',
};

/** Timeline methods of a clip, with their argument count. */
const METHODS: Record<string, number> = { stop: 0, play: 0, nextFrame: 0, prevFrame: 0, gotoAndStop: 1, gotoAndPlay: 1 };

type Value = string | number | boolean | null | undefined | { register: number };

interface Op { op: number; data: Uint8Array; /** Byte offset of the action, and of the action after it. */ pos: number; next: number }

/** A value on the stack that the reader follows: a constant, `random(n)`, or the test `random(n) == eq` (`not`: !=). */
type Sym = { k: 'const'; v: Value } | { k: 'rand'; n: number } | { k: 'test'; n: number; eq: number; not: boolean };

function readOps(body: Uint8Array): Op[] {
  const r = new Reader(body);
  const ops: Op[] = [];
  while (r.left) {
    const pos = r.pos, op = r.u8();
    if (op === 0) break;
    const len = op >= 0x80 ? r.u16() : 0;
    const data = r.bytesN(len);
    ops.push({ op, data, pos, next: r.pos });
  }
  return ops;
}

/** Byte offset to op index, for jump targets. The end of the last op maps to `ops.length`. */
function opIndex(ops: Op[]): Map<number, number> {
  const at = new Map(ops.map((o, i) => [o.pos, i]));
  if (ops.length) at.set(ops[ops.length - 1]!.next, ops.length);
  return at;
}

/** The values of one ActionPush body; strings of the constant pool resolved. Null for a push that does not read (cut
 *  short, a type from a later player). */
function pushValues(data: Uint8Array, pool: string[]): Value[] | null {
  const r = new Reader(data);
  const out: Value[] = [];
  try {
    while (r.left) {
      const type = r.u8();
      switch (type) {
        case 0: out.push(r.string()); break;
        case 1: out.push(r.f32()); break;
        case 2: out.push(null); break;
        case 3: out.push(undefined); break;
        case 4: out.push({ register: r.u8() }); break;
        case 5: out.push(r.u8() !== 0); break;
        case 6: {
          // the two 32-bit halves are stored high first
          const b = r.bytesN(8);
          out.push(new DataView(Uint8Array.from([...b.subarray(4, 8), ...b.subarray(0, 4)]).buffer).getFloat64(0, true));
          break;
        }
        case 7: out.push(r.s32()); break;
        case 8: out.push(pool[r.u8()] ?? null); break;
        case 9: out.push(pool[r.u16()] ?? null); break;
        default: return null;
      }
    }
  } catch (e) {
    if (!(e instanceof SwfError)) throw e;
    return null;
  }
  return out;
}

/**
 * The call `this.<method>(args)` as compilers write it, at `ops[i]`: push args (last first), the count and "this";
 * getVariable; push the method name; callMethod; pop. Returns the action and the ops it takes, or null.
 */
function thisCall(ops: Op[], i: number, pool: string[], target: string): TimelineCall | null {
  const [a, b, c, d, e] = ops.slice(i, i + 5);
  if (!a || !b || !c || !d || !e || a.op !== 0x96 || b.op !== 0x1c || c.op !== 0x96 || d.op !== 0x52 || e.op !== 0x17) return null;
  const head = pushValues(a.data, pool), name = pushValues(c.data, pool);
  if (!head || !name || name.length !== 1 || typeof name[0] !== 'string' || head[head.length - 1] !== 'this') return null;
  const method = name[0], argc = head[head.length - 2];
  if (!(method in METHODS) || argc !== METHODS[method] || head.length !== argc + 2) return null;
  if (method === 'gotoAndStop' || method === 'gotoAndPlay') {
    const f = head[0];
    if (typeof f === 'number' && Number.isInteger(f) && f >= 1) return { call: method, target, frame: f };
    if (typeof f === 'string') return { call: method, target, frame: f };
    return null;
  }
  return { call: method as TimelineCall['call'], target };
}

/**
 * The statement `this._visible = <boolean>` as compilers write it, at `ops[i]`: push "this"; getVariable; push
 * "_visible" and the value; setMember (4 ops). Returns the value, or undefined.
 */
function thisVisible(ops: Op[], i: number, pool: string[]): boolean | undefined {
  const [a, b, c, d] = ops.slice(i, i + 4);
  if (!a || !b || !c || !d || a.op !== 0x96 || b.op !== 0x1c || c.op !== 0x96 || d.op !== 0x4f) return undefined;
  const obj = pushValues(a.data, pool), set = pushValues(c.data, pool);
  return obj && set && obj.length === 1 && obj[0] === 'this' && set.length === 2 && set[0] === '_visible' && typeof set[1] === 'boolean' ? set[1] : undefined;
}

/**
 * What the load event of a clip (onClipEvent(load)) sets `_visible` of the clip to, or undefined: the actions
 * `this._visible = <boolean>` and `_visible = <boolean>` (setProperty 7).
 */
export function loadVisible(body: Uint8Array): boolean | undefined {
  const ops = readOps(body);
  let out: boolean | undefined;
  for (let i = 0; i < ops.length; i++) {
    const [a, b] = ops.slice(i, i + 2);
    out = thisVisible(ops, i, []) ?? out;
    if (a && b && a.op === 0x96 && b.op === 0x23) {
      const v = pushValues(a.data, []);
      if (v && v.length === 3 && v[0] === '' && v[1] === 7 && (typeof v[2] === 'boolean' || typeof v[2] === 'number')) out = !!v[2];
    }
  }
  return out;
}

/** The names that AS1/AS2 code can write (variables, members, functions), by the time when that code runs. */
export interface ScriptNames {
  /** Written by code that runs with a frame: frame actions, the frame events of a clip, class definitions. */
  frame: Set<string>;
  /** Written by code of a mouse or key event: button actions, the mouse and key events of a clip, and the body of a
   *  function that code stores as a mouse or key handler. */
  input: Set<string>;
}

/** The members that hold a mouse, key or focus handler of a clip, a button or a text field. */
const HANDLERS: Record<string, true> = {
  onPress: true, onRelease: true, onReleaseOutside: true, onRollOver: true, onRollOut: true, onDragOver: true, onDragOut: true,
  onMouseDown: true, onMouseUp: true, onMouseMove: true, onMouseWheel: true, onKeyDown: true, onKeyUp: true, onSetFocus: true,
  onKillFocus: true, onChanged: true,
};

/** The last value of the push at `op`, when it is a string. */
function pushedName(op: Op | undefined, pool: string[]): string | undefined {
  if (op?.op !== 0x96) return undefined;
  const v = pushValues(op.data, pool);
  const last = v?.[v.length - 1];
  return typeof last === 'string' ? last : undefined;
}

/**
 * Adds the names that the actions `body` can write to `out`: to `out.input` when the actions belong to a mouse or key
 * event (`input`), and for the body of a function that the actions store as a handler (`x.onRelease = function ()
 * {...}`), else to `out.frame`. The reader does not follow the stack: a name is each string of a push, but not the
 * string that a getVariable or a getMember right after the push reads. A function name is a name too.
 */
export function scriptNames(body: Uint8Array, input: boolean, out: ScriptNames): void {
  const ops = readOps(body);
  const at = opIndex(ops);
  let pool: string[] = [];
  /** The op after the last handler body that started before the current op. */
  let handlerEnd = 0;
  ops.forEach((o, i) => {
    const set = input || i < handlerEnd ? out.input : out.frame;
    if (o.op === 0x88) {
      const r = new Reader(o.data);
      pool = Array.from({ length: r.u16() }, () => r.string());
    } else if (o.op === 0x9b || o.op === 0x8e) {
      const name = new Reader(o.data).string(), d = o.data;
      const end = d.length >= 2 ? at.get(o.next + (d[d.length - 2]! | (d[d.length - 1]! << 8))) : undefined;
      const member = pushedName(ops[i - 1], pool);
      if (name) set.add(name);
      else if (member !== undefined && HANDLERS[member] && end !== undefined && ops[end]?.op === 0x4f) handlerEnd = Math.max(handlerEnd, end);
    } else if (o.op === 0x96) {
      const v = pushValues(o.data, pool) ?? [];
      const read = ops[i + 1]?.op === 0x1c || ops[i + 1]?.op === 0x4e;
      v.forEach((x, k) => { if (typeof x === 'string' && !(read && k === v.length - 1)) set.add(x); });
    }
  });
}

/** `a == b` of AS2 (ActionEquals2) for two constants, or undefined when the reader does not know the result (a
 *  register, or two types that the player converts). */
function constEquals(a: Value, b: Value): boolean | undefined {
  const none = (v: Value) => v === undefined || v === null;
  if ((typeof a === 'object' && a !== null) || (typeof b === 'object' && b !== null)) return undefined;
  if (none(a) || none(b)) return none(a) && none(b);
  return typeof a === typeof b ? a === b : undefined;
}

/**
 * The timeline actions of one DoAction body on frame `frame` (0-based). `unset`: the variables that no code writes
 * with a frame (only code of a mouse or key event writes them). Such a variable reads as undefined, so a test on it
 * has one result and the reader takes that case.
 */
export function readActions(body: Uint8Array, frame: number, unset?: ReadonlySet<string>): FrameScript {
  const ops = readOps(body);
  const at = opIndex(ops);
  const code = ops.map((o) => NAMES[o.op] ?? `0x${o.op.toString(16)}`);
  let opaque = false;
  /** No branch came before the current op: it runs each time the frame script runs. */
  let straight = true;
  let target = '';
  let pool: string[] = [];
  /** Variables that hold `random(n)`. */
  const vars = new Map<string, Sym>();
  /** The actions of ops `lo`..`hi - 1`. */
  const block = (lo: number, hi: number): ScriptAction[] => {
    const actions: ScriptAction[] = [];
    const stack: Sym[] = [];
    const lost = () => { opaque = true; stack.length = 0; };
    for (let i = lo; i < hi; i++) {
      const call = i + 5 <= hi ? thisCall(ops, i, pool, target) : null;
      if (call) {
        actions.push(call);
        i += 4;
        continue;
      }
      const { op } = ops[i]!;
      const shown = straight && i + 4 <= hi ? thisVisible(ops, i, pool) : undefined;
      if (shown !== undefined) {
        actions.push({ call: 'visible', target: '', value: shown });
        i += 3;
        continue;
      }
      if (op === 0x9b || op === 0x8e) {
        // a function definition: its body follows it and does not run with the frame script. The last 2 bytes of the
        // action give the size of the body.
        const d = ops[i]!.data;
        const to = d.length >= 2 ? at.get(ops[i]!.next + (d[d.length - 2]! | (d[d.length - 1]! << 8))) : undefined;
        lost();
        if (to === undefined || to > hi) straight = false;
        else i = to - 1;
        continue;
      }
      if (BRANCHES.has(op)) straight = false;
      const data = new Reader(ops[i]!.data);
      switch (op) {
        case 0x07: actions.push({ call: 'stop', target }); break;
        case 0x06: {
          // gotoFrame then play is gotoAndPlay
          const last = actions[actions.length - 1];
          if (last && last.call === 'gotoAndStop' && last.target === target) last.call = 'gotoAndPlay';
          else actions.push({ call: 'play', target });
          break;
        }
        case 0x04: actions.push({ call: 'nextFrame', target }); break;
        case 0x05: actions.push({ call: 'prevFrame', target }); break;
        case 0x81: actions.push({ call: 'gotoAndStop', target, frame: data.u16() + 1 }); break;
        case 0x8c: actions.push({ call: 'gotoAndStop', target, frame: data.string() }); break;
        case 0x8b: {
          // tellTarget("name") / ("/a/b") / ("a.b"): a path of named children below this clip
          const t = data.string().replace(/^\/+/, '').replace(/^this\.?/, '').replace(/[/:]/g, '.');
          if (/^_root|^_parent|^_level|\.\./.test(t)) opaque = true;
          target = t;
          break;
        }
        case 0x88: {
          // the constant pool of the push actions after it (no effect on the timeline)
          const n = data.u16();
          pool = Array.from({ length: n }, () => data.string());
          break;
        }
        case 0x09: case 0x08: break; // sound and quality: nothing on the picture
        case 0x96: {
          // a push that does not read makes the script opaque
          const v = pushValues(ops[i]!.data, pool);
          if (!v) lost();
          else for (const x of v) stack.push({ k: 'const', v: x });
          break;
        }
        case 0x30: {
          // random(n)
          const n = stack.pop();
          if (n?.k === 'const' && typeof n.v === 'number' && Number.isInteger(n.v) && n.v > 0) stack.push({ k: 'rand', n: n.v });
          else lost();
          break;
        }
        case 0x1d: {
          // name = random(n)
          const v = stack.pop(), name = stack.pop();
          if (v?.k === 'rand' && name?.k === 'const' && typeof name.v === 'string') vars.set(name.v, v);
          else lost();
          break;
        }
        case 0x1c: {
          const name = stack.pop();
          const key = name?.k === 'const' && typeof name.v === 'string' ? name.v : undefined;
          const v = key === undefined ? undefined : vars.get(key);
          if (v) stack.push(v);
          else if (key !== undefined && unset?.has(key)) stack.push({ k: 'const', v: undefined });
          else lost();
          break;
        }
        case 0x0e: case 0x49: {
          const b = stack.pop(), a = stack.pop();
          const r = a?.k === 'rand' ? a : b?.k === 'rand' ? b : undefined, c = a?.k === 'const' ? a : b?.k === 'const' ? b : undefined;
          // two constants: only ActionEquals2 (0x49). The older ActionEquals compares numbers.
          const eq = op === 0x49 && a?.k === 'const' && b?.k === 'const' ? constEquals(a.v, b.v) : undefined;
          if (r && c && typeof c.v === 'number') stack.push({ k: 'test', n: r.n, eq: c.v, not: false });
          else if (eq !== undefined) stack.push({ k: 'const', v: eq });
          else lost();
          break;
        }
        case 0x12: {
          const t = stack.pop();
          if (t?.k === 'test') stack.push({ ...t, not: !t.not });
          else if (t?.k === 'const' && (typeof t.v === 'boolean' || t.v === undefined)) stack.push({ k: 'const', v: !t.v });
          else lost();
          break;
        }
        case 0x99: {
          // a jump ahead leaves out the actions up to its target (the end of the first case of an if). A jump back
          // is a loop: the reader does not follow it.
          const to = at.get(ops[i]!.next + data.s16());
          if (to !== undefined && to > i && to <= hi) i = to - 1;
          else { lost(); straight = false; }
          break;
        }
        case 0x9d: {
          // if (test) jump: the actions up to the jump target run when the test fails. A jump at their end skips the
          // actions of the other case.
          const t = stack.pop();
          const to = at.get(ops[i]!.next + data.s16());
          if (to === undefined || to <= i || to > hi) { lost(); straight = false; break; }
          if (t?.k === 'const' && typeof t.v === 'boolean') {
            // a test with one result: the script runs on, or from the jump target
            if (t.v) i = to - 1;
            break;
          }
          const skip = ops[to - 1]!;
          const end = skip.op === 0x99 && to - 1 > i ? at.get(skip.next + new Reader(skip.data).s16()) : undefined;
          const both = end !== undefined && end >= to && end <= hi;
          const after = both ? end : to;
          if (t?.k !== 'test') {
            // a test that the reader cannot follow: it takes the actions of neither case. A return in them can end
            // the script.
            lost();
            if (ops.slice(i + 1, after).some((o) => o.op === 0x3e)) straight = false;
            i = after - 1;
            break;
          }
          const fall = block(i + 1, both ? to - 1 : to), jumped = both ? block(to, end) : [];
          actions.push({ call: 'random', target: '', n: t.n, eq: t.eq, hit: t.not ? fall : jumped, miss: t.not ? jumped : fall });
          i = after - 1;
          break;
        }
        default: lost();
      }
    }
    if (stack.length) opaque = true;
    return actions;
  };
  const actions = block(0, ops.length);
  return { frame, method: '', actions, opaque, code };
}
