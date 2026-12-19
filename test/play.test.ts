// The Flash timeline player: clip playheads, statically read stop() scripts, loops that keep their objects, and seeks
// that give the same display list as playing through.
import { expect, test } from 'bun:test';
import type { DocCharacter, Frame, Motion, SwfDoc } from '../src/format/doc';
import { SwfPlayer, type Instance } from '../src/play';
import type { Homography } from '../src/geom';

const shape: DocCharacter = { kind: 'shape', id: 1, bounds: { xmin: 0, xmax: 1, ymin: 0, ymax: 1 }, fills: [], lines: [], paths: [] };
const empty = (n: number): Frame[] => Array.from({ length: n }, () => ({ ops: [] }));
const placed = (depth: number, char: number): Frame => ({ ops: [{ op: 'place', depth, move: false, char }] });

function movie(): SwfDoc {
  return {
    v: 1, source: { file: 't', sha256: '' }, swfVersion: 10, stage: { x: 0, y: 0, width: 100, height: 100 }, fps: 30, frameCount: 40,
    background: [0, 0, 0, 255], symbols: {}, skipped: {}, warnings: [],
    characters: {
      1: shape,
      10: { kind: 'sprite', id: 10, timeline: { frames: [placed(1, 1), ...empty(2)] } },
      11: { kind: 'sprite', id: 11, timeline: { frames: [placed(1, 12), ...empty(1)] } },
      12: { kind: 'sprite', id: 12, timeline: { frames: empty(5) } },
    },
    root: { frames: [{ ops: [{ op: 'place', depth: 1, move: false, char: 10 }, { op: 'place', depth: 2, move: false, char: 11 }] }, ...empty(39)] },
    scripts: { 10: [{ frame: 1, method: 'frame2', actions: [{ call: 'stop', target: '' }], opaque: false, code: [] }] },
  };
}

const child = (i: Instance, depth: number) => i.children.get(depth)!;

test('a clip plays to its stop() and stays there', () => {
  const p = new SwfPlayer(movie());
  expect(child(p.at(0), 1).frame).toBe(0);
  expect(child(p.at(1), 1).frame).toBe(1);
  expect(child(p.at(9), 1).frame).toBe(1);
});

test('a looping clip keeps the child its first frame placed, and the child plays on', () => {
  const p = new SwfPlayer(movie());
  for (let t = 0; t < 12; t++) {
    const loop = child(p.at(t), 2);
    expect(loop.frame).toBe(t % 2);
    expect(child(loop, 1).frame).toBe(t % 5);
  }
});

test('a seek gives the same display list as playing through', () => {
  const json = (i: unknown) => JSON.stringify(i, (_, v) => (v instanceof Map ? [...v] : v));
  const through = new SwfPlayer(movie());
  const frames = new Map<number, string>();
  for (let t = 0; t < 40; t++) frames.set(t, json(through.at(t)));
  const seek = new SwfPlayer(movie());
  for (const t of [37, 3, 31, 0, 29, 30, 12, 39, 1]) expect(json(seek.at(t))).toBe(frames.get(t)!);
});

test('a clip in the up state of a button plays from the tick the button appears', () => {
  const doc = movie();
  const up = { states: ['up' as const], char: 12, depth: 1, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } };
  const over = { ...up, states: ['over' as const], char: 1, depth: 2 };
  doc.characters[20] = { kind: 'button', id: 20, records: [up, over] };
  doc.root.frames[3] = placed(3, 20);
  const p = new SwfPlayer(doc);
  for (let t = 3; t < 12; t++) {
    const button = child(p.at(t), 3);
    expect([...button.children.keys()]).toEqual([1]);
    expect(child(button, 1).frame).toBe((t - 3) % 5);
  }
});

/** A 100 x 100 px stage; the root places shape `box` on frame 0 and a z tween drives it on frames 2..4. */
function tweened(): SwfDoc {
  const n = 3;
  const flat = (v: number) => Array<number>(n).fill(v);
  const tween: Motion = {
    target: 'box', start: 2, duration: n, x: flat(0), y: flat(0), z: [0, 100, 200], scaleX: flat(1), scaleY: flat(1), skewX: flat(0),
    skewY: flat(0), rotationX: flat(0), rotationY: flat(0), rotationZ: flat(0), cx: [0.2, 0.6, 1].map((am) => ({ rm: 1, gm: 1, bm: 1, am, ra: 0, ga: 0, ba: 0, aa: 0 })),
    initial: [50, 50, 0], point: [0, 0], pointZ: 0,
  };
  return {
    ...movie(), stage: { x: 0, y: 0, width: 2000, height: 2000 }, frameCount: 8, scripts: {},
    root: { frames: [{ ops: [{ op: 'place', depth: 1, move: false, char: 1, name: 'box' }] }, ...empty(7)] },
    motions: { 0: [tween] },
  };
}

/** Where homography `h` puts local point (x, y) twips. */
const map = (h: Homography, x: number, y: number) => {
  const w = h[6]! * x + h[7]! * y + h[8]!;
  return [(h[0]! * x + h[1]! * y + h[2]!) / w, (h[3]! * x + h[4]! * y + h[5]!) / w];
};

test('a 3D tween moves its target away along z under the default projection, then holds its last frame', () => {
  const p = new SwfPlayer(tweened());
  const focal = 50 / Math.tan((55 * Math.PI) / 360);
  expect(child(p.at(1), 1).persp).toBeUndefined();
  for (const [frame, z] of [[2, 0], [3, 100], [4, 200], [6, 200]] as const) {
    const box = child(p.at(frame), 1);
    // local (10 px, 0) is 10 px right of the projection centre (the stage centre), shrunk by f / (f + z)
    const [x, y] = map(box.persp!, 200, 0);
    expect(x! / 20).toBeCloseTo(50 + (10 * focal) / (focal + z), 6);
    expect(y! / 20).toBeCloseTo(50, 6);
    expect(box.cx!.am).toBeCloseTo(Math.min(frame - 2, 2) * 0.4 + 0.2, 9);
  }
  // back before the tween: the timeline state, as placed
  const before = child(p.at(1), 1);
  expect(before.persp).toBeUndefined();
  expect(before.cx).toBeUndefined();
});

test('a random branch gives the same choice for a tick on a seek as on a play through', () => {
  const doc = movie();
  doc.characters[10] = { kind: 'sprite', id: 10, timeline: { frames: empty(4) } };
  doc.scripts = { 10: [{ frame: 1, method: '', opaque: false, code: [], actions: [
    { call: 'random', target: '', n: 2, eq: 0, hit: [{ call: 'gotoAndStop', target: '', frame: 4 }], miss: [{ call: 'gotoAndPlay', target: '', frame: 1 }] },
  ] }] };
  const p = new SwfPlayer(doc);
  const played = Array.from({ length: 40 }, (_, t) => child(p.at(t), 1).frame);
  // the clip loops over frames 0 and 1 until the branch hits, then stays on frame 3
  const stop = played.indexOf(3);
  expect(stop).toBeGreaterThan(0);
  expect(played.slice(0, stop)).toEqual(Array.from({ length: stop }, (_, t) => t % 2));
  expect(played.slice(stop).every((f) => f === 3)).toBe(true);
  for (const t of [39, stop, stop - 1, 2]) expect(child(new SwfPlayer(doc).at(t), 1).frame).toBe(played[t]!);
});

test('a frame script that sets _visible hides the clip from the tick it runs', () => {
  const doc = movie();
  doc.scripts = { 10: [{ frame: 1, method: '', opaque: false, code: [], actions: [{ call: 'visible', target: '', value: false }] }] };
  const p = new SwfPlayer(doc);
  expect(child(p.at(0), 1).visible).toBe(true);
  expect(child(p.at(1), 1).visible).toBe(false);
  // the clip loops: frame 0 has no script, the clip stays hidden
  expect(child(p.at(3), 1).visible).toBe(false);
  expect(child(new SwfPlayer(doc).at(3), 1).visible).toBe(false);
});

test('the bitmap of an object with filters is made again when its colour transform changes, not when it only moves', () => {
  const doc = movie();
  doc.characters[1] = { ...shape, bounds: { xmin: 0, xmax: 400, ymin: 0, ymax: 400 } };
  const at = (tx: number) => ({ a: 1, b: 0, c: 0, d: 1, tx, ty: 0 });
  const cx = (am: number) => ({ rm: 1, gm: 1, bm: 1, am, ra: 0, ga: 0, ba: 0, aa: 0 });
  doc.root.frames[0] = { ops: [{ op: 'place', depth: 5, move: false, char: 1, matrix: at(0), filters: [{ type: 'blur', blurX: 4, blurY: 4, passes: 1 }] }] };
  for (let k = 1; k <= 4; k++) doc.root.frames[k] = { ops: [{ op: 'place', depth: 5, move: true, matrix: at(7 * k), ...(k === 3 ? { cx: cx(0.5) } : {}) }] };
  const made = (t: number) => child(new SwfPlayer(doc).at(t), 5).cache!.world.tx;
  expect([1, 2, 3, 4].map(made)).toEqual([0, 0, 21, 21]);
});

test('a child replaced inside a bitmap without a px step adds a patch at the move of that tick', () => {
  const doc = movie();
  doc.characters[1] = { ...shape, bounds: { xmin: 0, xmax: 400, ymin: 0, ymax: 400 } };
  doc.characters[13] = { ...shape, id: 13, bounds: { xmin: 100, xmax: 600, ymin: 0, ymax: 200 } };
  // a child that keeps the box of the sprite the same size (a new size makes the bitmap again)
  doc.characters[14] = { ...shape, id: 14, bounds: { xmin: 0, xmax: 800, ymin: 0, ymax: 400 } };
  const first: Frame = { ops: [{ op: 'place', depth: 1, move: false, char: 1 }, { op: 'place', depth: 2, move: false, char: 14 }] };
  doc.characters[20] = { kind: 'sprite', id: 20, timeline: { frames: [first, { ops: [] }, { ops: [{ op: 'place', depth: 1, move: true, char: 13 }] }, { ops: [] }] } };
  const at = (tx: number) => ({ a: 1, b: 0, c: 0, d: 1, tx, ty: 0 });
  doc.root.frames[0] = { ops: [{ op: 'place', depth: 5, move: false, char: 20, matrix: at(0), filters: [{ type: 'blur', blurX: 4, blurY: 4, passes: 1 }] }] };
  for (let k = 1; k <= 3; k++) doc.root.frames[k] = { ops: [{ op: 'place', depth: 5, move: true, matrix: at(7 * k) }] };
  const cache = (t: number) => child(new SwfPlayer(doc).at(t), 5).cache!;
  expect(cache(1).patches).toBeUndefined();
  // the old and the new child, at the part of a px of tick 2 (moved 14 twips); the bitmap keeps its place
  expect(cache(3)).toMatchObject({ world: { tx: 0 }, dx: 21, patches: [{ box: { xmin: 0, xmax: 600, ymin: 0, ymax: 400 }, dx: 14, dy: 0 }] });
});
