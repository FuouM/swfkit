// The 16:9 mod of Cirno's Perfect Math Class, on a small movie with the shapes and depths that it names: objects that
// the movie shows only on its stage go on to the edge of the 16:9 box, and the lyric line stays over the band of the
// chorus also when another mod put its own shape in place of the band. With the mod without lyrics the line and its
// button go, and the captions stay where the movie has them.
import { expect, test } from 'bun:test';
import clean from '../mods/iosys_toho9_sansuukyoushitsu/clean';
import wide from '../mods/iosys_toho9_sansuukyoushitsu/wide';
import type { DocCharacter, Frame, PlaceOp, Shape, SwfDoc } from '../src/format/doc';
import { defineMod, modPlayback, type Mod } from '../src/mod';

const box = (id: number, w: number, h: number, paths = 1): Shape => ({
  kind: 'shape', id, bounds: { xmin: 0, xmax: w, ymin: 0, ymax: h }, lines: [],
  fills: Array.from({ length: paths }, () => ({ type: 'solid' as const, color: [90, 90, 90, 255] as [number, number, number, number] })),
  paths: Array.from({ length: paths }, (_, style) => ({ kind: 'fill' as const, style, path: [0, 0, 0, 1, w, 0, 1, w, h, 1, 0, h, 1, 0, 0] })),
});

const SPEED = 108;

/** A movie whose object at depth 123 first shows at frame 336 and then moves right, and whose lyric (depth 241) and
 *  band (depth 110) show from frame 661. A caption (depth 17) shows from frame 493, the switch of the lyric line (depth
 *  259, with its buttons "Lyric off" and "Lyric on" at 2 and 4) on all frames. */
function movie(): SwfDoc {
  const at = (tx: number) => ({ a: 1, b: 0, c: 0, d: 1, tx, ty: 0 });
  const place = (depth: number, char: number | undefined, tx: number): PlaceOp => ({ op: 'place', depth, move: char === undefined, ...(char === undefined ? {} : { char }), matrix: at(tx) });
  const frames: Frame[] = Array.from({ length: 700 }, (_, f) => ({
    ops: [
      ...(f === 0 ? [place(259, 30, 0)] : []),
      ...(f === 493 ? [place(17, 5, 0)] : []),
      ...(f === 336 ? [place(123, 112, -3000)] : []),
      ...(f > 336 ? [place(123, undefined, -3000 + (f - 336) * SPEED)] : []),
      ...(f === 661 ? [place(110, 259, 0), place(241, 5, 0)] : []),
    ],
  }));
  const characters: Record<number, DocCharacter> = {};
  for (const c of [box(5, 100, 100), box(41, 900, 900), box(112, 100, 100), box(259, 100, 100), box(639, 7300, 4620, 6)]) characters[c.id] = c;
  characters[30] = { kind: 'sprite', id: 30, timeline: { frames: [{ ops: [place(2, 5, 0), place(4, 5, 0)] }] } };
  return {
    v: 1, source: { file: 't', sha256: '' }, swfVersion: 8, stage: { x: 0, y: 0, width: 9600, height: 7200 }, fps: 30, frameCount: 700,
    background: [0, 0, 0, 255], symbols: {}, skipped: {}, warnings: [], scripts: {}, characters, root: { frames },
  };
}

test('an object that appears at the edge of the stage comes in from the side', () => {
  const p = modPlayback(movie(), [wide]).player;
  const x = (tick: number) => p.at(tick).children.get(tick < 336 ? 123.01 : 123)?.matrix.tx;
  expect(x(326)).toBeUndefined();
  for (let tick = 327; tick < 340; tick++) expect(x(tick)).toBe(-3000 + (tick - 336) * SPEED);
});

test('the lyric line is over the band of the chorus, also when a mod changes the shape of the band', () => {
  const other = defineMod({
    id: 'other', title: 'other', movie: 't',
    load: (define) => {
      const id = define(box(0, 50, 50)).id;
      return (_tick, f) => f.edit({ char: 259 }, (c) => { c.char = id; });
    },
  });
  for (const mods of [[wide], [other, wide]]) {
    const root = modPlayback(movie(), mods).player.at(690);
    expect(root.children.get(241)!.matrix.ty).toBe(-1180);
    expect(root.children.get(109.75)!.matrix.tx).toBeLessThan(root.children.get(110)!.matrix.tx);
  }
});

test('without lyrics the line goes, the switch shows "Lyric off" and the captions do not move', () => {
  const plain = modPlayback(movie(), [clean]).player.at(690);
  expect(plain.children.has(241)).toBe(false);
  expect([...plain.children.get(259)!.children.keys()]).toEqual([2]);
  expect(modPlayback(movie(), [clean, wide]).player.at(690).children.has(241)).toBe(false);
  const caption = (mods: Mod[]) => modPlayback(movie(), mods).player.at(540).children.get(17)!.matrix.ty;
  expect(caption([wide])).toBe(-440);
  expect(caption([clean, wide])).toBe(0);
});

test('Cirno swings on round the clock until the art is out of the 16:9 box', () => {
  const doc = movie();
  // a turn of 6 degrees a tick about (5000, 4000) that also grows, as the movie has it: gone after tick 2435
  const turn = (n: number) => {
    const k = 1.0064 ** n, r = (-6 * n * Math.PI) / 180, a = k * Math.cos(r), b = k * Math.sin(r);
    return { a, b, c: -b, d: a, tx: Math.round(5000 - 4000 * a), ty: Math.round(4000 - 4000 * b) };
  };
  const frames: Frame[] = Array.from({ length: 2460 }, (_, f) => ({
    ops: f < 2400 ? [] : f <= 2435
      ? [{ op: 'place', depth: 20, move: f > 2400, ...(f > 2400 ? {} : { char: 5 }), matrix: turn(f - 2435) }]
      : f === 2436 ? [{ op: 'remove', depth: 20 }] : [],
  }));
  const p = modPlayback({ ...doc, frameCount: frames.length, root: { frames } }, [wide]).player;
  for (let tick = 2436; tick <= 2449; tick++) {
    const m = p.at(tick).children.get(20.01)!.matrix, e = turn(tick - 2435);
    for (const k of ['a', 'b', 'c', 'd'] as const) expect(m[k]).toBeCloseTo(e[k], 2);
    expect(Math.abs(m.tx - e.tx)).toBeLessThan(40);
    expect(Math.abs(m.ty - e.ty)).toBeLessThan(40);
  }
  expect(p.at(2450).children.get(20.01)).toBeUndefined();
});
