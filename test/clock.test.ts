// The clock of the web player over a sound whose time moves in steps, as in Firefox.
import { expect, test } from 'bun:test';
import { SoundClock } from '../site/src/clock';

/** The clock at each frame of a 60 Hz page for `s` seconds; `sound` gives the time of the sound at a page time (s). */
function run(s: number, sound: (t: number) => number, rate = 1): number[] {
  const c = new SoundClock();
  return Array.from({ length: Math.round(s * 60) }, (_, k) => c.read(sound(k / 60), (k * 1000) / 60, rate));
}
const steps = (t: number) => Math.floor(t / 0.04 + 1e-9) * 0.04;

test('a sound in steps of 40 ms gives a new frame of a 60 fps movie on each frame of the page', () => {
  const ts = run(10, steps).slice(60);
  for (let k = 1; k < ts.length; k++) expect(Math.abs(ts[k]! - ts[k - 1]! - 1 / 60)).toBeLessThan(0.005);
  // the steps alone: 25 a second
  expect(new Set(run(1, (t) => t).map((_, k) => steps(k / 60))).size).toBe(25);
});

test('the clock stays with the sound, also when the sound runs a little faster than the page', () => {
  for (const [f, rate] of [[1, 1], [1.002, 1], [0.998, 1], [2, 2], [0.5, 0.5]] as const) {
    run(60, (t) => steps(t) * f, rate).forEach((t, k) => expect(Math.abs(t - (k / 60) * f)).toBeLessThan(0.045 * Math.max(1, f)));
  }
});

test('the clock waits for the start of the sound and stops with it', () => {
  const ts = run(3, (t) => 5 + steps(Math.min(Math.max(0, t - 1), 1)));
  expect(ts[50]).toBe(5);
  expect(ts[179]!).toBeLessThan(6.11);
  expect(ts[179]).toBe(ts[150]!);
  for (let k = 1; k < ts.length; k++) expect(ts[k]!).toBeGreaterThanOrEqual(ts[k - 1]!);
});

test('a jump of the sound is a jump of the clock', () => {
  const ts = run(2, (t) => (t < 1 ? steps(t) : steps(t) + 30));
  expect(ts[60]!).toBeGreaterThanOrEqual(31);
});
