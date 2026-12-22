import { describe, expect, test } from 'bun:test';
import wide, { boxAt } from '../mods/chirumiru/wide';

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
    // the top (px) of the raised fist, of Mystia's hat (twice), of the raised card, of the ribbon in the shout, of Yuka's flower
    for (const [from, to, top] of [[60, 61, -40], [1258, 1321, -20], [1692, 1713, -83], [2413, 2474, -26], [3420, 3530, -20], [3531, 3551, -65]] as const) {
      for (let t = from; t <= to; t++) {
        const y = boxAt(t).y / 20;
        expect(y, `tick ${t}`).toBeLessThanOrEqual(top);
        // no more room than that: more puts the figure low, behind the lyric line
        expect(y, `tick ${t}`).toBeGreaterThan(top - 10);
      }
    }
  });

  test('a box that goes over to a new one does it in small steps', () => {
    for (let t = 214; t < 240; t++) expect(Math.abs(boxAt(t).y - boxAt(t - 1).y)).toBeLessThan(150);
    expect(boxAt(226)).toEqual(boxAt(300));
  });
});
