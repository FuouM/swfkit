// The 16:9 mod of lroom_marisa_stole: a flag card that goes on after it stops still covers the picture, and its front
// edge stays where the movie puts it.
import { expect, test } from 'bun:test';
import wide from '../mods/lroom_marisa_stole/wide';
import type { SwfDoc } from '../src/format/doc';
import { box } from '../src/geom';
import { modPlayback } from '../src/mod';

/** A root with one flag card (character `char`) at `tx`, `ty` twips. */
const movie = (char: number, tx: number, ty: number): SwfDoc => ({
  v: 1, source: { file: 't', sha256: '' }, swfVersion: 10, stage: { x: 0, y: 0, width: 9600, height: 7200 }, fps: 30, frameCount: 1,
  background: [255, 255, 255, 255], symbols: {}, skipped: {}, warnings: [], scripts: {},
  characters: { [char]: { kind: 'sprite', id: char, timeline: { frames: [{ ops: [] }] } } },
  root: { frames: [{ ops: [{ op: 'place', depth: 114, move: false, char, matrix: { a: 1, b: 0, c: 0, d: 1, tx, ty } }] }] },
});

// the place of each card on its last tick: it went on by 5 px from the centre of the stage
const CARDS: [name: string, char: number, dx: number, dy: number][] = [
  ['France', 345, 0, 100], ['Holland', 347, -100, 0], ['Tibet', 350, 0, -100], ['Kyoto', 352, 100, 0],
  ['London', 355, 0, 100], ['Russian', 357, -100, 0], ['Orleans', 359, 0, -100],
];

for (const [name, char, dx, dy] of CARDS) {
  test(`the ${name} card covers the picture on its last tick`, () => {
    const card = modPlayback(movie(char, 4800 + dx, 3600 + dy), [wide]).player.at(0).children.get(114)!;
    const b = box(card.matrix, { xmin: -4800, xmax: 4800, ymin: -2700, ymax: 2700 });
    expect(b.xmin).toBeLessThanOrEqual(0);
    expect(b.xmax).toBeGreaterThanOrEqual(9600);
    expect(b.ymin).toBeLessThanOrEqual(900);
    expect(b.ymax).toBeGreaterThanOrEqual(6300);
    if (dx) expect(dx > 0 ? b.xmax : b.xmin).toBeCloseTo((dx > 0 ? 9600 : 0) + dx);
    if (dy) expect(dy > 0 ? b.ymax : b.ymin).toBeCloseTo((dy > 0 ? 6300 : 900) + dy);
  });
}
