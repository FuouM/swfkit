// The mods of iosys_d3_necromancer: the cooking signs slide across the whole wide picture without a gap, the guest at the
// table stays at the edge, grounds fill the picture and keep their gradient, and only the lyric lines go without lyrics.
import { expect, test } from 'bun:test';
import clean from '../mods/iosys_d3_necromancer/clean';
import english from '../mods/iosys_d3_necromancer/english';
import wide from '../mods/iosys_d3_necromancer/wide';
import type { FillStyle, Shape, SwfDoc } from '../src/format/doc';
import { box } from '../src/geom';
import { modPlayback, type Mod } from '../src/mod';
import type { Instance } from '../src/play';

const RED: FillStyle = { type: 'solid', color: [255, 0, 0, 255] };
/** A box from (x0, y0) to (x1, y1) px. */
const plate = (id: number, x0: number, y0: number, x1: number, y1: number, fill: FillStyle = RED): Shape => {
  const [xmin, ymin, xmax, ymax] = [x0 * 20, y0 * 20, x1 * 20, y1 * 20];
  return {
    kind: 'shape', id, bounds: { xmin, ymin, xmax, ymax }, fills: [fill], lines: [],
    paths: [{ kind: 'fill', style: 0, path: [0, xmin, ymin, 1, xmax, ymin, 1, xmax, ymax, 1, xmin, ymax, 1, xmin, ymin] }],
  };
};
interface Placed { shape: Shape; depth: number; x?: number }
/** A movie of `frames` frames that shows `placed` (at `x` px) on all of them. */
const movie = (placed: readonly Placed[], frames = 1): SwfDoc => ({
  v: 1, source: { file: 't', sha256: '' }, swfVersion: 9, stage: { x: 0, y: 0, width: 10240, height: 7680 }, fps: 30, frameCount: frames,
  background: [204, 204, 255, 255], symbols: {}, skipped: {}, warnings: [], scripts: {},
  characters: Object.fromEntries(placed.map(({ shape }) => [shape.id, shape])),
  root: {
    frames: Array.from({ length: frames }, (_, k) => ({
      ops: k ? [] : placed.map(({ shape, depth, x = 0 }) => ({ op: 'place' as const, depth, move: false, char: shape.id, matrix: { a: 1, b: 0, c: 0, d: 1, tx: x * 20, ty: 0 } })),
    })),
  },
});
/** The picture of `wide` and the box of an object of the root in twips. */
const PICTURE = wide.stage!;
const boxIn = (doc: SwfDoc, tick: number) => {
  const { player } = modPlayback(doc, [wide]);
  const root = player.at(tick);
  return (depth: number) => {
    const c: Instance = root.children.get(depth)!;
    return box(c.matrix, (player.doc.characters[c.char] as Shape).bounds);
  };
};

test('the cooking signs meet at every step of the slide and come in from outside of the picture', () => {
  for (const x of [512, 300, 7, 0]) {
    const at = boxIn(movie([
      { shape: plate(102, 0, 0, 512, 384), depth: 1, x: x - 512 }, { shape: plate(103, 15, 92, 168, 135), depth: 3, x: x - 512 },
      { shape: plate(107, 0, 0, 512, 384), depth: 4, x }, { shape: plate(109, 15, 92, 168, 135), depth: 9, x },
    ], 781), 780);
    const [first, second] = [at(1), at(4)];
    if (x === 512) expect(second.xmin).toBeGreaterThanOrEqual(PICTURE.x + PICTURE.width);
    if (x === 0) expect(second.xmin).toBeLessThanOrEqual(PICTURE.x);
    expect(second.xmax).toBeGreaterThanOrEqual(PICTURE.x + PICTURE.width);
    expect(first.xmax).toBeGreaterThanOrEqual(second.xmin);
    // the words keep their place on their sign, and the two signs move as one
    expect(at(9).xmin - at(3).xmin).toBeCloseTo(PICTURE.width + 40, -1);
  }
});

test('the guest at the table never leaves the left edge of the picture', () => {
  for (const x of [-120, -86, -15, 30]) {
    const left = boxIn(movie([{ shape: plate(130, 0, 0, 97, 241), depth: 16, x }]), 0)(16).xmin;
    expect(left).toBeLessThanOrEqual(PICTURE.x);
    if (x === -120) expect(left).toBe(-120 * 20);
  }
});

test('Orin and Utsuho come in from the sides of the wide picture and stop where they stop in the movie', () => {
  const orin = plate(449, 0, 0, 293, 340), utsuho = plate(448, 0, 0, 330, 390);
  const at = (tick: number, x: number, y: number) => boxIn(movie([{ shape: orin, depth: 23, x }, { shape: utsuho, depth: 20, x: y }], tick + 1), tick);
  const first = at(2555, -275, 495.2);
  // as little of them as the movie shows at its own edges
  expect(first(23).xmax).toBeCloseTo(PICTURE.x + 18 * 20, -1);
  expect(first(20).xmin).toBeCloseTo(PICTURE.x + PICTURE.width - 16.8 * 20, -1);
  const last = at(2561, -28, 231.2);
  expect(last(23).xmin).toBe(-28 * 20);
  expect(last(20).xmin).toBe(231.2 * 20);
});

test('the corridor fills the wide picture at both ends of its loop', () => {
  const parts = [[-2361.6, -2325.05], [-2324, -1358], [-1357, -459], [-458, 508.45]].map(([x0, x1]) => plate(476, x0!, -450, x1!, 569));
  const strip: Shape = { ...plate(476, -2361.6, -450, 508.45, 569), paths: parts.flatMap((p) => p.paths) };
  const doc = movie([], 2967);
  doc.characters[476] = strip;
  doc.characters[477] = { kind: 'sprite', id: 477, timeline: { frames: [{ ops: [{ op: 'place', depth: 2, move: false, char: 476, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } }] }] } };
  for (const [tick, tx] of [[2965, 2024.9], [2966, 74.7]] as const) {
    doc.root.frames[0]!.ops = [{ op: 'place', depth: 6, move: false, char: 477, matrix: { a: 0.876, b: 0, c: 0, d: 1.159, tx: Math.round(tx * 20), ty: 4200 } }];
    const { player } = modPlayback(doc, [wide]);
    const c = player.at(tick).children.get(6)!, b = box(c.matrix, (player.doc.characters[c.children.get(2)!.char] as Shape).bounds);
    expect(b.xmin).toBeLessThan(PICTURE.x);
    expect(b.xmax).toBeGreaterThan(PICTURE.x + PICTURE.width);
  }
});

test('a sky that ends at the band fills the picture, with its gradient where it was', () => {
  const sky: FillStyle = { type: 'linear', matrix: { a: 0, b: 0.2, c: -0.3, d: 0, tx: 5120, ty: 3800 }, spread: 'pad', linearRgb: false, stops: [{ ratio: 45, color: [0, 0, 0, 255] }, { ratio: 209, color: [9, 9, 9, 255] }] };
  const { player } = modPlayback(movie([{ shape: plate(175, 0, 42, 512, 343, sky), depth: 2 }]), [wide]);
  const drawn = player.doc.characters[player.at(0).children.get(2)!.char] as Shape;
  expect(drawn.bounds.xmin).toBeLessThanOrEqual(PICTURE.x);
  expect(drawn.bounds.xmax).toBeGreaterThanOrEqual(PICTURE.x + PICTURE.width);
  expect(drawn.bounds.ymin).toBeLessThanOrEqual(0);
  expect(drawn.bounds.ymax).toBeGreaterThanOrEqual(7680);
  expect(drawn.fills).toEqual([sky]);
});

test('without lyrics the lines go in every combination, and the replay button at their depth stays', () => {
  const combos: Mod[][] = [[clean], [clean, english], [clean, wide], [clean, english, wide]];
  const line = movie([{ shape: plate(68, 132, 350, 376, 372), depth: 74 }]), button = movie([{ shape: plate(479, 0, 0, 20, 20), depth: 74 }]);
  for (const mods of combos) {
    expect(modPlayback(line, mods).player.at(0).children.has(74)).toBe(false);
    expect(modPlayback(button, mods).player.at(0).children.get(74)!.char).toBe(479);
  }
  expect(modPlayback(line, [english, wide]).player.at(0).children.get(74)!.char).not.toBe(68);
});
