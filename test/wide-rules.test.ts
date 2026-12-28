// The rules of tools/wide/check.ts on small synthetic frames: each bug of a wide mod gives its finding, and the ticks
// around it give none.
import { expect, test } from 'bun:test';
import { Checker, PictureFinder, type Area, type Finding, type Pair, type Rule } from '../tools/wide/rules';

const SIZE = { width: 160, height: 90 };
/** The old picture: 4:3 in the middle. */
const PICTURE: Area = { x0: 20, y0: 0, x1: 140, y1: 90 };
type Rgb = readonly [number, number, number];
const SKY: Rgb = [90, 140, 200], RED: Rgb = [200, 40, 40], BLACK: Rgb = [0, 0, 0], STAGE: Rgb = [204, 204, 255];

const frame = (color: Rgb): Uint8Array => fill(new Uint8Array(SIZE.width * SIZE.height * 3), { x0: 0, y0: 0, x1: SIZE.width, y1: SIZE.height }, color);
function fill(px: Uint8Array, a: Area, color: Rgb): Uint8Array {
  for (let y = a.y0; y < a.y1; y++) for (let x = a.x0; x < a.x1; x++) px.set(color, (y * SIZE.width + x) * 3);
  return px;
}
/** The movie on a black page: `wide` without the sides. */
const pair = (wide: Uint8Array): Pair => {
  const plain = fill(fill(wide.slice(), { ...PICTURE, x0: 0, x1: PICTURE.x0 }, BLACK), { ...PICTURE, x0: PICTURE.x1, x1: SIZE.width }, BLACK);
  return { plain, wide };
};
const check = (frames: readonly Uint8Array[]): Finding[] => {
  const c = new Checker(SIZE, PICTURE, STAGE);
  frames.forEach((f, t) => c.add(t, pair(f)));
  return c.findings;
};
const brief = (f: readonly Finding[]) => f.map(({ rule, side, from, to }): [Rule, Finding['side'], number, number] => [rule, side, from, to]);

const sky = frame(SKY);
const right = fill(sky.slice(), { x0: 143, y0: 10, x1: 160, y1: 90 }, RED);

test('the picture of the movie is the part that most ticks have in common', () => {
  const finder = new PictureFinder(SIZE);
  for (let t = 0; t < 10; t++) finder.add(pair(sky));
  expect(finder.picture()).toEqual(PICTURE);
});

test('a still wide picture has no finding', () => {
  expect(check(Array.from({ length: 30 }, () => sky))).toEqual([]);
});

test('an object that comes at the side while the picture stands still pops', () => {
  const found = check([sky, sky, sky, right, right, right]);
  expect(brief(found.filter((f) => f.rule === 'pop'))).toEqual([['pop', 'right', 3, 3]]);
});

test('a cut of the whole picture is no pop', () => {
  expect(check([sky, sky, sky, frame(RED), frame(RED), frame(RED)]).filter((f) => f.rule === 'pop' || f.rule === 'flash')).toEqual([]);
});

test('another picture for one tick is a flash', () => {
  expect(brief(check([sky, sky, right, sky, sky]).filter((f) => f.rule === 'flash'))).toEqual([['flash', 'right', 2, 2]]);
});

test('art that ends at the old edge leaves the side black or in the colour of the stage', () => {
  for (const color of [BLACK, STAGE]) {
    const short = fill(sky.slice(), { ...PICTURE, x0: 0, x1: PICTURE.x0 }, color);
    expect(brief(check([short, short, short]).filter((f) => f.rule === 'empty'))).toEqual([['empty', 'left', 0, 2]]);
  }
  // a black picture has no cut
  expect(check([frame(BLACK), frame(BLACK), frame(BLACK)])).toEqual([]);
});

test('a ground in another colour at the side makes a seam', () => {
  const two = fill(sky.slice(), { ...PICTURE, x0: PICTURE.x1, x1: SIZE.width }, RED);
  const [seam] = check([two, two, two]).filter((f) => f.rule === 'seam');
  expect(seam).toMatchObject({ side: 'right', from: 0, to: 2, line: PICTURE.x1 });
});

test('a side that stands still while the picture beside it moves', () => {
  const stripes = (t: number) => {
    const px = sky.slice();
    for (let x = PICTURE.x0; x < PICTURE.x1; x += 20) fill(px, { x0: x + (t % 2) * 10, x1: x + (t % 2) * 10 + 10, y0: 0, y1: 90 }, RED);
    return px;
  };
  const found = brief(check(Array.from({ length: 30 }, (_, t) => stripes(t))).filter((f) => f.rule === 'still'));
  expect(found.map(([, side]) => side)).toEqual(['left', 'right']);
});

test('a light line at the edge of the frame', () => {
  const lined = fill(sky.slice(), { x0: 0, y0: 0, x1: SIZE.width, y1: 1 }, [110, 160, 210]);
  expect(brief(check([lined, lined, lined, lined, sky]))).toEqual([['line', 'top', 2, 3]]);
  // a line that passes by is none
  expect(check([sky, lined, lined, sky, sky]).filter((f) => f.rule === 'line')).toEqual([]);
});
