// The mods of Miracle∞Hinacle on a small movie with the ids and depths that they name: the wreath of the 16:9 mod grows
// one daisy a tick on its wide oval and keeps the daisies of its foot over the ribbons, the offering box leaves the
// 16:9 box and not only the 4:3 picture, the lyric line keeps its place on the screen where the box changes, and the
// English line takes the place of all glyphs of the line that is a row of texts, also without lyrics. The surprises: a click
// shows a clip from its tick on and not before it, the coins count, and the clicked daisies of the wreath dance.
import { expect, test } from 'bun:test';
import clean from '../mods/iosys_d4_hinacle/clean';
import english from '../mods/iosys_d4_hinacle/english';
import surprises from '../mods/iosys_d4_hinacle/surprises';
import wide from '../mods/iosys_d4_hinacle/wide';
import { click, isFound } from '../mods/surprise';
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

const button = (id: number): DocCharacter => ({ kind: 'button', id, records: [{ states: ['hit'], char: 2, depth: 1, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } }] }) as DocCharacter;
const digits: DocCharacter = {
  kind: 'font', id: 170, name: 't', em: 1000, bold: false, italic: false, codes: [...'0123456789'].map((c) => c.charCodeAt(0)),
  glyphs: Array.from({ length: 10 }, () => [0, 0, 0, 1, 500, 0, 1, 500, -700, 1, 0, 0]), advances: Array(10).fill(550),
};
const sprite = (id: number, ...frames: PlaceOp[][]): DocCharacter => ({ kind: 'sprite', id, timeline: { frames: frames.map((ops) => ({ ops })) } });
const stop = (frame: number) => ({ frame, method: '', actions: [{ call: 'stop' as const, target: '' }], opaque: false, code: [] });

test('a click shows the UFO from its tick on, a seek before it does not, and the button is gone after it', () => {
  const doc = movie(60, [place(6, 393)], [
    digits, shape(2, 5000), shape(388, 1110), shape(390, 600), button(389),
    sprite(393, [place(2, 388), place(3, 389)], [{ op: 'remove', depth: 3 } as never, place(3, 392)]),
    sprite(392, [place(1, 390)], [place(1, 390, -200)], [place(1, 390, -400)]),
  ]);
  doc.scripts = { 393: [stop(0), stop(1)], 392: [stop(2)] };
  const clicks = new Map<string, readonly number[]>(), p = play(doc, [wide, surprises.mod(clicks)]);
  const inside = (tick: number) => p.at(tick).children.get(6)!.children.get(3)!;
  const [target] = surprises.targets(doc, p.at(20));
  expect(target).toMatchObject({ key: 'moon', hit: { box: { xmin: -5000, xmax: 5000 } } });
  click(clicks, target!, 20);
  expect(inside(20).char).toBe(389);
  p.refresh();
  expect([20, 21, 22, 40].map((t) => inside(t).children.get(1)?.matrix.tx)).toEqual([0, -200, -400, -400]);
  expect(surprises.targets(doc, p.at(20))).toEqual([]);
  expect(inside(19).char).toBe(389);
  // a click on an earlier tick takes the place of the first one
  click(clicks, target!, 10);
  p.refresh();
  expect(clicks.get('moon')).toEqual([10]);
  expect(inside(19).children.get(1)!.matrix.tx).toBe(-400);
});

test('the offering box counts the coins up to the tick', () => {
  const doc = movie(30, [place(40, 197)], [
    digits, shape(164, 1700), sprite(166, [place(1, 164)]), shape(171, 100), sprite(197, [place(13, 166), place(108, 171)]),
  ]);
  const clicks = new Map<string, readonly number[]>(), p = play(doc, [surprises.mod(clicks)]);
  const [target] = surprises.targets(doc, p.at(0));
  for (let t = 1; t <= 12; t++) click(clicks, target!, t);
  p.refresh();
  const count = (tick: number) => [...p.at(tick).children.get(40)!.children.values()].filter((c) => c.depth >= 108).length;
  // the empty text, one digit, two digits
  expect([p.at(0).children.get(40)!.children.get(108)!.char, count(9), count(10)]).toEqual([171, 1, 2]);
  expect(isFound(target!, surprises.targets(doc, p.at(12)))).toBe(true);
});

test('the wreath is found with its last daisy, in 4:3 and in 16:9', () => {
  const doc = movie(4760, [place(485, 936, 6400, 960), place(487, 936, 9000, 1500)], [
    digits, shape(930, 1091), shape(931, 500), sprite(933, [place(2, 930)], [place(3, 931)]), sprite(936, [place(1, 933)]),
  ]);
  doc.scripts = { 933: [stop(0), stop(1)] };
  for (const [mods, n] of [[[], 2], [[wide], 20]] as const) {
    const clicks = new Map<string, readonly number[]>(), p = play(doc, [...mods, surprises.mod(clicks)]);
    const targets = surprises.targets(doc, p.at(4740));
    expect(targets).toHaveLength(n);
    targets.forEach((t, i) => {
      click(clicks, t, 4740);
      p.refresh();
      expect(isFound(t, surprises.targets(doc, p.at(4740)))).toBe(i === n - 1);
    });
    // each daisy has the clip of its own click
    expect([...p.at(4741).children.values()].filter((c) => c.char === 936 && c.children.get(1)!.children.has(3))).toHaveLength(n);
  }
});
