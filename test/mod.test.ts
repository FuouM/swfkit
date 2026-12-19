// Mods: the edits apply in list order on a copy of the display list, the movie's own display list stays as it is, and
// a seek shows the same edited display list as playback.
import { expect, test } from 'bun:test';
import type { DocCharacter, Font, Frame, SwfDoc } from '../src/format/doc';
import { defineMod, modPlayback, object, text, type Mod } from '../src/mod';
import type { Instance } from '../src/play';

const shape: DocCharacter = { kind: 'shape', id: 1, bounds: { xmin: 0, xmax: 20, ymin: 0, ymax: 20 }, fills: [], lines: [], paths: [] };
const label: DocCharacter = { kind: 'text', id: 2, bounds: { xmin: 0, xmax: 20, ymin: 0, ymax: 20 }, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, runs: [] };
const at = (tx: number) => ({ a: 1, b: 0, c: 0, d: 1, tx, ty: 0 });

/** A root with a clip (depth 1: a shape that moves each frame of the clip), a text (depth 2) and a shape that moves
 *  each root frame (depth 3). */
function movie(): SwfDoc {
  const moves = (n: number, depth: number): Frame[] => Array.from({ length: n }, (_, f) => ({
    ops: [f === 0 ? { op: 'place', depth, move: false, char: 1, matrix: at(0) } : { op: 'place', depth, move: true, matrix: at(f * 20) }],
  }));
  const root = moves(60, 3);
  root[0]!.ops.push({ op: 'place', depth: 1, move: false, char: 10 }, { op: 'place', depth: 2, move: false, char: 2 });
  return {
    v: 1, source: { file: 't', sha256: '' }, swfVersion: 10, stage: { x: 0, y: 0, width: 2000, height: 1500 }, fps: 30, frameCount: 60,
    background: [0, 0, 0, 255], symbols: {}, skipped: {}, warnings: [], scripts: {},
    characters: { 1: shape, 2: label, 10: { kind: 'sprite', id: 10, timeline: { frames: moves(7, 1) } } },
    root: { frames: root },
  };
}

/** The display list as plain data. */
function tree(i: Instance): unknown {
  return [...i.children.values()].sort((a, b) => a.depth - b.depth).map((c) => ({ d: c.depth, c: c.char, tx: c.matrix.tx, v: c.visible, k: tree(c) }));
}

const shift = (id: string, fn: (tx: number) => number): Mod => defineMod({
  id, title: id, movie: 't',
  load: () => (_tick, f) => f.edit({ path: [3] }, (c) => { c.matrix = at(fn(c.matrix.tx)); }),
});

test('mods apply in the order of the list', () => {
  const add = shift('add', (tx) => tx + 100), twice = shift('twice', (tx) => tx * 2);
  const tx = (mods: Mod[]) => modPlayback(movie(), mods).player.at(5).children.get(3)!.matrix.tx;
  expect(tx([add, twice])).toBe((100 + 100) * 2);
  expect(tx([twice, add])).toBe(100 * 2 + 100);
});

test("a mod leaves the movie's own display list as it is", () => {
  const mod = defineMod({
    id: 'all', title: 'all', movie: 't',
    load: (define) => {
      const extra = object({ char: define(shape).id, depth: 9 });
      return (_tick, f) => {
        f.remove({ path: [2] });
        f.edit({ under: [1], char: 1 }, (c) => { c.visible = false; });
        f.swap(new Map([[1, 2]]));
        f.add(extra, [1]);
      };
    },
  });
  const pb = modPlayback(movie(), [mod]);
  const before = JSON.stringify(tree(pb.player.source.at(4)));
  const edited = pb.player.at(4);
  expect(JSON.stringify(tree(pb.player.source.at(4)))).toBe(before);
  expect(edited.children.has(2)).toBe(false);
  expect(edited.children.get(3)!.char).toBe(2);
  const clip = edited.children.get(1)!;
  expect(clip.children.get(1)).toMatchObject({ char: 2, visible: false });
  expect(clip.children.has(9)).toBe(true);
});

test('a seek shows the same edited display list as playback', () => {
  const mod = defineMod({
    id: 'odd', title: 'odd', movie: 't',
    load: () => (tick, f) => { if (tick % 2) f.remove({ char: 1 }); },
  });
  const played = modPlayback(movie(), [shift('add', (tx) => tx + 7), mod]);
  const lists = Array.from({ length: 60 }, (_, t) => JSON.stringify(tree(played.player.at(t))));
  const sought = modPlayback(movie(), [shift('add', (tx) => tx + 7), mod]);
  for (const t of [41, 3, 58, 17, 17, 0, 30, 29]) expect(JSON.stringify(tree(sought.player.at(t)))).toBe(lists[t]!);
});

test('new characters get ids after those of the movie, in the order of the mods', () => {
  const ids: number[] = [];
  const definer = (id: string) => defineMod({ id, title: id, movie: 't', load: (define) => { ids.push(define(shape).id, define(shape).id); return () => {}; } });
  const pb = modPlayback(movie(), [definer('a'), definer('b')]);
  expect(ids).toEqual([65537, 65538, 65539, 65540]);
  expect(pb.player.char(65539)?.kind).toBe('shape');
});

test('the shown box is the stage of the last mod that has one', () => {
  const box = { x: -500, y: 0, width: 3000, height: 1500 };
  const wide = defineMod({ id: 'wide', title: 'wide', movie: 't', stage: box });
  const plain = modPlayback(movie(), [shift('add', (tx) => tx)]).player;
  expect(plain.box).toEqual(movie().stage);
  const p = modPlayback(movie(), [wide, shift('add', (tx) => tx)]).player;
  expect(p.box).toEqual(box);
  expect(p.doc.stage).toEqual(box);
  expect(p.view(10)).toEqual(box);
});

test('text() places each line by its alignment and gives each line its colour', () => {
  // two glyphs: "A" 500 units wide and a space 250 units wide, 1000 units an em
  const font: Font = { kind: 'font', id: 7, name: 'f', em: 1000, bold: false, italic: false, glyphs: [[0, 0, -700, 1, 500, -700, 1, 500, 0, 1, 0, 0], []], codes: [65, 32], advances: [500, 250] };
  const red: [number, number, number, number] = [255, 0, 0, 255], blue: [number, number, number, number] = [0, 0, 255, 255];
  const t = text('AA\nA A', font, 100, 50, { size: 20, color: red, colors: [red, blue], align: 'center', leading: 30 });
  // em 20 px = 400 twips: "AA" is 400 twips wide, "A A" 500
  expect(t.runs.map((r) => [r.x, r.y, r.height])).toEqual([[1800, 1000, 400], [1750, 1600, 400]]);
  expect(t.runs.map((r) => r.color)).toEqual([red, blue]);
  expect(t.runs[1]!.glyphs).toEqual([[0, 200], [1, 100], [0, 200]]);
  expect(() => text('B', font, 0, 0, { size: 20, color: red })).toThrow();
});
