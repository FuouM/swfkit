// The mods of Ultimate Yakiniku Restaurant, on a small movie with the ids and depths that they name: a longer
// background goes on in the direction of its lines and does not change inside, the 16:9 box always holds the whole
// picture, the lyric line goes to a place where it covers no other text, an object that the movie drops at the edge of
// its stage goes on, and the mod without lyrics leaves the button of the end card at the depth of the line.
import { expect, test } from 'bun:test';
import clean from '../mods/iosys_toho11_kyuukyokuyakinikurestaurant/clean';
import { erase } from '../mods/iosys_toho11_kyuukyokuyakinikurestaurant/labels';
import { goOn } from '../mods/iosys_toho11_kyuukyokuyakinikurestaurant/sides';
import wide from '../mods/iosys_toho11_kyuukyokuyakinikurestaurant/wide';
import type { DocCharacter, Frame, PathData, PlaceOp, Shape, SwfDoc } from '../src/format/doc';
import { modPlayback, type Mod } from '../src/mod';

/** A shape of one fill for each contour group of `paths` (px). */
const shape = (id: number, ...paths: number[][][]): Shape => {
  const all = paths.map((group) => group.flatMap((c): PathData => c.flatMap((v, i) => (i % 2 ? [] : [i ? 1 : 0, v * 20, c[i + 1]! * 20]))));
  const xs = paths.flat().flatMap((c) => c.filter((_, i) => i % 2 === 0)), ys = paths.flat().flatMap((c) => c.filter((_, i) => i % 2 === 1));
  return {
    kind: 'shape', id, lines: [],
    bounds: { xmin: Math.min(...xs) * 20, xmax: Math.max(...xs) * 20, ymin: Math.min(...ys) * 20, ymax: Math.max(...ys) * 20 },
    fills: paths.map((_, k) => ({ type: 'solid' as const, color: [k * 40, 90, 90, 255] as [number, number, number, number] })),
    paths: all.map((path, style) => ({ kind: 'fill' as const, style, path })),
  };
};
const box = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];
const points = (p: PathData) => { const out: string[] = []; for (let k = 0; k < p.length; k += 3) out.push(`${p[k + 1]! / 20},${p[k + 2]! / 20}`); return out; };

test('the end of a background goes on along its lines, and parts that touch stay together', () => {
  // a rail that falls 1 px in 10 px, and the wall under it. The rail has a joint at x 40
  const s = shape(1, [[0, 0, 40, 4, 100, 10, 100, 20, 0, 10, 0, 0]], [[0, 10, 100, 20, 100, 60, 0, 60, 0, 10]]);
  const [rail, wall] = goOn(s, { by: 0, edge: 0 }, { by: 30, edge: 1 }).paths.map((p) => points(p.path));
  expect(rail).toEqual(['0,0', '40,4', '130,13', '130,23', '0,10', '0,0']);
  expect(wall).toEqual(['0,10', '130,23', '130,60', '0,60', '0,10']);
});

test('without its glyphs a label is whole paper: the holes of the glyphs go in every fill, the paper stays', () => {
  const glyph = box(20, 20, 30, 30), s = shape(1, [box(0, 0, 100, 50), glyph], [glyph], [box(60, 20, 70, 30)]);
  const clear = erase(s, [15, 15, 40, 40]);
  expect(clear.paths.map((p) => points(p.path).length)).toEqual([5, 5]);
});

const LINE = 61, REPLAY = 1660, CREDIT = 88, ARM = 516, OTHER = 5;

/** A lyric line at depth 176 (from tick 12, the button "Re" from tick 3085), a credit (90..150), and an arm that moves
 *  out at 11 px a tick and is dropped at tick 1056, where another object takes its depth. */
function movie(): SwfDoc {
  const at = (tx: number) => ({ a: 1, b: 0, c: 0, d: 1, tx, ty: 0 });
  const place = (depth: number, char: number | undefined, tx = 0): PlaceOp => ({ op: 'place', depth, move: char === undefined, ...(char === undefined ? {} : { char }), matrix: at(tx) });
  const frames: Frame[] = Array.from({ length: 3098 }, (_, f) => ({
    ops: [
      ...(f === 0 ? [place(192, 30)] : []),
      ...(f === 12 ? [place(176, LINE)] : []),
      ...(f === 90 ? [place(24, CREDIT)] : []),
      ...(f === 150 ? [{ op: 'remove' as const, depth: 24 }] : []),
      ...(f === 1045 ? [place(18, ARM, 7000)] : []),
      ...(f > 1045 && f < 1056 ? [place(18, undefined, 7000 + (f - 1045) * 220)] : []),
      ...(f === 1056 ? [{ op: 'remove' as const, depth: 18 }, place(18, OTHER)] : []),
      ...(f === 3085 ? [{ op: 'remove' as const, depth: 176 }, place(176, REPLAY)] : []),
    ],
  }));
  const characters: Record<number, DocCharacter> = { 30: { kind: 'sprite', id: 30, timeline: { frames: [{ ops: [place(2, OTHER), place(5, OTHER)] }] } } };
  for (const id of [LINE, REPLAY, CREDIT, ARM, OTHER]) characters[id] = shape(id, [box(0, 0, 10, 10)], [box(2, 2, 8, 8)]);
  return {
    v: 1, source: { file: 't', sha256: '' }, swfVersion: 8, stage: { x: 0, y: 0, width: 9600, height: 7200 }, fps: 30, frameCount: frames.length,
    background: [255, 255, 255, 255], symbols: {}, skipped: {}, warnings: [], scripts: {}, characters, root: { frames },
  };
}
const y = (mods: Mod[], tick: number, depth: number) => modPlayback(movie(), mods).player.at(tick).children.get(depth)?.matrix.ty;

test('the lyric line is in the picture and off the texts there, and goes without the button of the end card', () => {
  const p = modPlayback(movie(), [wide]).player;
  for (const tick of [0, 1500, 2957, 2958, 3004, 3005]) {
    const v = p.view(tick);
    // the whole picture of the movie is in the box, which is 16:9
    expect(v.x <= 0 && v.x + v.width >= 9600 && v.y <= 460 && v.y + v.height >= 6720).toBe(true);
    expect(Math.abs(v.width / v.height - 16 / 9)).toBeLessThan(0.001);
  }
  expect(y([wide], 1500, 176)).toBeLessThan(0);
  // the order of the court fills the picture: the box goes lower there, and the line stays under it
  expect(y([wide], 2990, 176)).toBe(0);
  expect(p.view(2990).height).toBeGreaterThan(p.view(1500).height);
  // the credits make room for the line only when it is there
  expect(y([wide], 100, 24)).toBeLessThan(0);
  expect(y([clean, wide], 100, 24)).toBe(0);
  for (const mods of [[clean], [clean, wide]]) {
    expect(y(mods, 1500, 176)).toBeUndefined();
    expect(y(mods, 3090, 176)).toBe(0);
  }
});

test('an object that the movie drops at the edge of its stage goes on, also when another one takes its depth', () => {
  const p = modPlayback(movie(), [wide]).player;
  const arm = (tick: number) => [...p.at(tick).children.values()].find((c) => c.char === ARM)?.matrix.tx;
  for (let tick = 1046; tick <= 1057; tick++) expect(arm(tick)).toBe(7000 + (tick - 1045) * 220);
  expect(arm(1058)).toBeUndefined();
  expect(p.at(1056).children.get(18)!.char).toBe(OTHER);
});
