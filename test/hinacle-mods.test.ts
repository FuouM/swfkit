// The mods of Miracle∞Hinacle on a small movie with the ids and depths that they name: the wreath of the 16:9 mod grows
// one daisy a tick on its wide oval and keeps the daisies of its foot over the ribbons, the offering box leaves the
// 16:9 box and not only the 4:3 picture, the lyric line keeps its place on the screen where the box changes, and the
// English line takes the place of all glyphs of the line that is a row of texts, also without lyrics.
import { expect, test } from 'bun:test';
import clean from '../mods/iosys_d4_hinacle/clean';
import english from '../mods/iosys_d4_hinacle/english';
import wide from '../mods/iosys_d4_hinacle/wide';
import type { DocCharacter, Frame, PlaceOp, Shape, StaticText, SwfDoc } from '../src/format/doc';
import { box } from '../src/geom';
import { modPlayback, type Mod } from '../src/mod';

const shape = (id: number, x: number, y = x): Shape => ({
  kind: 'shape', id, bounds: { xmin: -x, xmax: x, ymin: -y, ymax: y }, lines: [], fills: [{ type: 'solid', color: [90, 90, 90, 255] }],
  paths: [{ kind: 'fill', style: 0, path: [0, -x, -y, 1, x, -y, 1, x, y, 1, -x, y, 1, -x, -y] }],
});
const glyph = (id: number): StaticText => ({ kind: 'text', id, bounds: { xmin: 0, xmax: 400, ymin: 0, ymax: 400 }, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, runs: [] });
const place = (depth: number, char: number, tx = 0, ty = 0): PlaceOp => ({ op: 'place', depth, move: false, char, matrix: { a: 1, b: 0, c: 0, d: 1, tx, ty } });

/** A movie of `frames` frames whose first frame has `ops`, with `more` ops on other frames. */
function movie(frames: number, ops: PlaceOp[], characters: DocCharacter[], more: Record<number, Frame['ops']> = {}): SwfDoc {
  return {
    v: 1, source: { file: 't', sha256: '' }, swfVersion: 8, stage: { x: 0, y: 0, width: 12800, height: 9600 }, fps: 30, frameCount: frames,
    background: [255, 255, 255, 255], symbols: {}, skipped: {}, warnings: [], scripts: {},
    characters: Object.fromEntries(characters.map((c) => [c.id, c])),
    root: { frames: Array.from({ length: frames }, (_, f) => ({ ops: f === 0 ? ops : more[f] ?? [] })) },
  };
}
const play = (doc: SwfDoc, mods: Mod[]) => modPlayback(doc, mods).player;

test('the wreath grows by one daisy a tick to an even oval in the box, and its foot is over the ribbons', () => {
  const p = play(movie(4801, [place(486, 925, 6400, 960)], [shape(925, 1100), shape(936, 1100)], { 4735: [{ op: 'remove', depth: 486 }, place(509, 936, 6400, 960)] }), [wide]);
  const daisies = (tick: number) => [...p.at(tick).children.values()].filter((c) => c.char === 925 || c.char === 936);
  expect([4712, 4715, 4731, 4734, 4800].map((t) => daisies(t).length)).toEqual([1, 4, 20, 20, 20]);
  const all = daisies(4800), view = p.view(4800);
  for (const { matrix: m } of all) {
    expect(Math.min(m.tx - view.x, view.x + view.width - m.tx)).toBeGreaterThan(700);
    const near = all.map((o) => Math.hypot(o.matrix.tx - m.tx, o.matrix.ty - m.ty)).sort((a, b) => a - b);
    expect(near[1]).toBeGreaterThan(1750);
    expect(near[2]).toBeLessThan(1900);
  }
  // the clip of the ribbons ends at depth 557
  expect(all.filter((c) => c.depth > 557).every((c) => c.matrix.ty > 8000)).toBe(true);
  expect(all.filter((c) => c.depth > 557)).toHaveLength(3);
});

test('the offering box and its dolls end outside the 16:9 box, together', () => {
  const sign = shape(164, 1700, 1000);
  const doc = movie(800, [place(40, 197, 7220, 4840)], [
    sign, shape(193, 200, 200),
    { kind: 'sprite', id: 197, timeline: { frames: [{ ops: [place(14, 193, 600), place(93, 164, 7600)] }] } },
  ]);
  const p = play(doc, [wide]);
  const at = (tick: number, depth: number) => p.at(tick).children.get(40)!.children.get(depth)!;
  // the box stands still until tick 632
  expect(at(600, 93).matrix.tx).toBe(7600);
  expect(box(at(700, 93).matrix, sign.bounds).xmin + 7220).toBeGreaterThan(wide.stage!.x + wide.stage!.width);
  expect(at(700, 14).matrix.tx - 600).toBe(at(700, 93).matrix.tx - 7600);
});

test('the lyric line has the same place and size on the screen in both boxes', () => {
  const p = play(movie(4713, [place(588, 60, 6400, 4800)], [shape(23, 4800, 300), { kind: 'sprite', id: 60, timeline: { frames: [{ ops: [place(1, 23, 0, 3300)] }] } }]), [wide]);
  const screen = (tick: number) => {
    const v = p.view(tick), c = p.at(tick).children.get(588)!, x = (c.matrix.tx - v.x) / v.width, y = (c.matrix.ty + 3300 * c.matrix.d - v.y) / v.height;
    return [x, y, c.matrix.a / v.width, c.matrix.d / v.height];
  };
  expect(p.view(4711).width).toBeLessThan(p.view(4712).width);
  const [before, after] = [screen(4711), screen(4712)];
  before.forEach((v, i) => expect(after[i]).toBeCloseTo(v, 3));
});

test('the English line takes the place of every glyph text, and goes without lyrics', () => {
  const clip = { kind: 'sprite' as const, id: 60, timeline: { frames: [{ ops: [place(1, 23), place(2, 33, 2000), place(3, 34, 1000), place(4, 48, 0)] }] } };
  const doc = movie(1, [place(588, 60)], [shape(23, 4800, 300), glyph(33), glyph(34), glyph(48), clip]);
  for (const mods of [[english], [english, wide]]) {
    const line = [...play(doc, mods).at(0).children.get(588)!.children.values()];
    expect(line.map((c) => c.depth).sort()).toEqual([1, 2]);
    expect(line.some((c) => [33, 34, 48].includes(c.char))).toBe(false);
  }
  expect(play(doc, [english, clean, wide]).at(0).children.has(588)).toBe(false);
});
