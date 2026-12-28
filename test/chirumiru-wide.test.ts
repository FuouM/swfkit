import { describe, expect, test } from 'bun:test';
import wide, { boxAt, ENTRIES } from '../mods/chirumiru/wide';

describe('the boxes of chirumiru wide', () => {
  const ticks = Array.from({ length: 3800 }, (_, t) => t);

  test('each box is 16:9, is centred across, holds the band and stays in the clip box', () => {
    const clip = wide.clip!;
    for (const t of ticks) {
      const b = boxAt(t), at = `tick ${t}`;
      expect(Math.abs(b.width / b.height - 16 / 9), at).toBeLessThan(0.001);
      expect(Math.abs(b.x + b.width / 2 - 5120), at).toBeLessThan(2);
      expect(b.x, at).toBeLessThanOrEqual(0);
      expect(b.y, at).toBeLessThanOrEqual(960);
      expect(b.y + b.height, at).toBeGreaterThanOrEqual(6720);
      expect(b.y, at).toBeGreaterThanOrEqual(clip.y);
      expect(b.x, at).toBeGreaterThanOrEqual(clip.x);
      expect(b.y + b.height, at).toBeLessThanOrEqual(clip.y + clip.height);
    }
  });

  test('the figures that are higher than the stage show whole: the box goes up past the top of the stage', () => {
    // the top (px) of the raised card, of Yuka's flower
    for (const [from, to, top] of [[1692, 1731, -83], [3531, 3551, -65]] as const) {
      for (let t = from; t <= to; t++) {
        const y = boxAt(t).y / 20;
        expect(y, `tick ${t}`).toBeLessThanOrEqual(top);
        // no more room than that: more puts the figure low, behind the lyric line
        expect(y, `tick ${t}`).toBeGreaterThan(top - 10);
      }
    }
  });

  test('shots with whole figures keep the middle of the movie: the box is centred on the band', () => {
    // the chorus with the fan (twice), the spotlights, the game screen, Utsuho, the shout, the night, the sunrise
    for (const [from, to] of [[815, 1433], [1732, 1772], [2094, 2731], [2973, 3530]] as const) {
      for (let t = from; t <= to; t++) expect(boxAt(t).y + boxAt(t).height / 2, `tick ${t}`).toBe(192 * 20);
    }
  });

  test('the mod adds no camera moves: the box changes only where the movie cuts', () => {
    // the first tick of each shot of the movie where the box may change (seen in the movie without mods)
    const cuts = [60, 96, 140, 494, 815, 1434, 1456, 1479, 1533, 1554, 1614, 1692, 1732, 1773, 1824, 1852, 1914, 1934, 2033, 2074, 2094,
      2732, 2800, 2812, 2856, 2892, 2936, 2973, 3531, 3552, 3613, 3636, 3681];
    const changes = ticks.filter((t) => t > 0 && !Bun.deepEquals(boxAt(t), boxAt(t - 1)));
    expect(changes.filter((t) => !cuts.includes(t))).toEqual([]);
  });

  test('what comes in from the edge of the band starts outside the box', () => {
    for (const { from, to, axis, by } of ENTRIES) {
      const b = boxAt(from), at = `tick ${from}`;
      // the band starts at x 0 and y 48 px: the box shows this much more there
      expect(-by * 20, at).toBeGreaterThan(axis === 'tx' ? -b.x : 960 - b.y);
      expect(boxAt(to), at).toEqual(b);
    }
  });
});
