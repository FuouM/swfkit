// SamePicture (src/same.ts): a tick repeats the picture only when nothing that a renderer reads changed.
import { expect, test } from 'bun:test';
import type { Matrix } from '../src/format/doc';
import { object } from '../src/mod';
import type { Instance } from '../src/play';
import { SamePicture } from '../src/same';

const VIEW: Matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
/** A root with a clip that holds one shape, all new objects; `o` changes the shape. */
function root(o: Partial<Instance> = {}): Instance {
  const shape = { ...object({ char: 1, depth: 1, matrix: { ...VIEW, tx: 20 } }), ...o };
  const clip: Instance = { ...object({ char: 2, depth: 3 }), children: new Map([[shape.depth, shape]]) };
  return { ...object({ char: 0, depth: 0 }), children: new Map([[3, clip]]) };
}

test('the same list repeats, also as new objects and at another frame of its clips', () => {
  const s = new SamePicture();
  expect(s.next(root(), VIEW, 1)).toBe(false);
  expect(s.next(root(), VIEW, 1)).toBe(true);
  expect(s.next(root({ frame: 7, key: '7:0' }), VIEW, 1)).toBe(true);
  s.reset();
  expect(s.next(root(), VIEW, 1)).toBe(false);
});

test('each change of what draws is a new picture, and so is the way back', () => {
  const cx = { rm: 1, gm: 1, bm: 1, am: 0.5, ra: 0, ga: 0, ba: 0, aa: 0 };
  const cache = { world: VIEW, dx: 0, dy: 0, filters: '', list: undefined, cx: undefined, w: 1, h: 1 };
  const changes: Partial<Instance>[] = [
    { char: 5 }, { depth: 2 }, { ratio: 9 }, { visible: false }, { clip: 4 }, { matrix: { ...VIEW, tx: 21 } }, { cx }, { cx: { ...cx, aa: 1 } },
    { filters: [] }, { blend: 'add' }, { persp: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, { sharp: true }, { cache }, { cache: { ...cache, dx: 1 } },
    { cache: { ...cache, patches: [] } }, { children: new Map([[1, object({ char: 1, depth: 1 })]]) },
  ];
  const s = new SamePicture();
  s.next(root(), VIEW, 1);
  for (const c of changes) {
    expect(s.next(root(c), VIEW, 1), JSON.stringify(c)).toBe(false);
    expect(s.next(root(c), VIEW, 1), JSON.stringify(c)).toBe(true);
    expect(s.next(root(), VIEW, 1), JSON.stringify(c)).toBe(false);
  }
  expect(s.next(root(), { ...VIEW, tx: 1 }, 1)).toBe(false);
  expect(s.next(root(), { ...VIEW, tx: 1 }, 2)).toBe(false);
});
