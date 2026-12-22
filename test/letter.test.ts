import { describe, expect, test } from 'bun:test';
import { HEAVY } from '../mods/fonts/heavy';
import { POP } from '../mods/fonts/pop';
import { SUB as CHIRUMIRU } from '../mods/chirumiru/sub';
import { lettering, restyle, type LetterStyle } from '../mods/letter';
import { SUB as MARISA } from '../mods/lroom_marisa_stole/sub';
import { SUB as OVERDRIVE } from '../mods/lroom_overdrive/sub';
import { oneLine, relook, subtitle, type SubStyle } from '../mods/sub';
import type { Rgba, Shape, SwfDoc } from '../src/format/doc';
import { text } from '../src/mod';

const WHITE: Rgba = [255, 255, 255, 255], RED: Rgba = [255, 0, 0, 255], BLUE: Rgba = [0, 0, 255, 255];
const style: LetterStyle = { font: POP, size: 20, face: WHITE };
const width = (s: Shape) => (s.bounds.xmax - s.bounds.xmin) / 20;
const colors = (s: Shape) => s.fills.map((f) => (f.type === 'solid' ? f.color : null));

describe('restyle', () => {
  test('keeps the places and the colours of the letters', () => {
    const t = text('ab\ncd', POP, 100, 50, { size: 20, color: RED, colors: [RED, BLUE], align: 'center' });
    const s = restyle(t, () => POP, {});
    expect(colors(s)).toEqual([RED, BLUE]);
    const plain = lettering('ab\ncd', { ...style, x: 100, y: 50, baseline: true });
    expect(Math.abs((s.bounds.xmin + s.bounds.xmax) / 40 - (plain.bounds.xmin + plain.bounds.xmax) / 40)).toBeLessThan(1);
    expect(Math.abs(s.bounds.ymin - plain.bounds.ymin)).toBeLessThan(3);
  });

  test('a bold face and the edges make the letters larger, the edge of the full width under the face', () => {
    const t = text('ab', POP, 0, 0, { size: 20, color: RED });
    const s = restyle(t, () => POP, { bold: 1, edges: [{ px: 3, paint: BLUE }] });
    expect(width(s) - width(restyle(t, () => POP, {}))).toBeCloseTo(6, 0);
    expect(s.paths[0]).toMatchObject({ kind: 'line' });
    expect(s.lines.map((l) => l.width)).toEqual([120, 40]);
  });
});

test('letters on a baseline stay on it, whatever their height', () => {
  const low = lettering('nnn', { ...style, baseline: true, y: 30 }), high = lettering('dnn', { ...style, baseline: true, y: 30 });
  // (the bowls reach a hair under the line)
  expect(Math.abs(low.bounds.ymax - high.bounds.ymax)).toBeLessThan(10);
});

describe('lyric lines', () => {
  const sub: SubStyle = { ...style, width: 200, accent: RED };

  test('the words between marks have the accent colour, and the marks do not show', () => {
    const s = subtitle('ab *cd* ef', 0, 0, sub);
    expect(colors(s)).toEqual([WHITE, RED]);
    expect(s.bounds).toEqual(subtitle('ab cd ef', 0, 0, sub).bounds);
  });

  test('a long line shrinks to the width of the style', () => {
    expect(width(subtitle('a very long line that goes on and on and on', 0, 0, sub))).toBeLessThanOrEqual(201);
  });

  test('two lines have the middle of one line', () => {
    const one = subtitle('HHH', 0, 0, sub).bounds, two = subtitle('HHH\nHHH', 0, 0, sub).bounds;
    expect(Math.abs((one.ymin + one.ymax) / 2 - (two.ymin + two.ymax) / 2)).toBeLessThan(40);
  });

  test('the styles of the movies fit their stages', () => {
    for (const [s, stage] of [[CHIRUMIRU, 512], [MARISA, 480], [OVERDRIVE, 480]] as const) {
      expect(width(subtitle('W'.repeat(80), 0, 0, s))).toBeLessThan(stage);
    }
  });

  test('relook gives the line of the movie the edges of the style, and leaves out a missing one', () => {
    const font = { ...HEAVY, id: 1 }, line = { ...text('ab', font, 0, 0, { size: 20, color: WHITE }), id: 2 };
    const doc = { characters: { 1: font, 2: line } } as unknown as SwfDoc, made: Shape[] = [];
    const swaps = relook((s) => { made.push(s); return { ...s, id: 9 }; }, doc, [2, 3], CHIRUMIRU, 0.5);
    expect([...swaps]).toEqual([[2, 9]]);
    expect(made[0]!.lines.length).toBe(CHIRUMIRU.edges!.length + 1);
  });
});

test('oneLine sets a lyric line of two lines as one line with the same middle', () => {
  const style = { font: POP, size: 21, width: 300, face: [255, 255, 255, 255] as [number, number, number, number], accent: [0, 0, 0, 255] as [number, number, number, number], edges: [] };
  const two = subtitle('Fire *Frost Columns* at once,\nto answer at once!', 40, 0, style);
  const one = oneLine(two, 640)!;
  const w = (s: typeof two) => s.bounds.xmax - s.bounds.xmin, h = (s: typeof two) => s.bounds.ymax - s.bounds.ymin;
  expect(h(one)).toBeLessThan(h(two) * 0.7);
  expect(w(one)).toBeGreaterThan(w(two));
  expect(w(one)).toBeLessThanOrEqual(640 * 20 + 40);
  expect(Math.abs((one.bounds.xmin + one.bounds.xmax) / 2 - 800)).toBeLessThan(40);
  expect(oneLine(one, 640)).toBeUndefined();
});
