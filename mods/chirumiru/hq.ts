// Chirumiru in high quality: sharp vector art where Flash Player draws a bitmap.
// The movie has CS4 3D motion tweens. Flash Player draws an object under a 3D tween flat into a bitmap at the scale of
// the stage and maps that bitmap through its perspective, so the edges of the object are soft. The tweens of `FLAT`
// only scale and move their object in all ticks: their perspective has no depth (the last row of the homography is
// 0, 0, w). This mod draws these objects as plain vector objects with the same transform. The tweens of `DEEP` have a
// true perspective: their flat picture takes the largest scale of their homography (`sharp`), not the scale of the
// stage.
// The lines take the pen `exact` (Mod.pen): Yuyuko shrinks slowly at 45 s, and with the pen of Flash Player all her
// lines get thinner by a whole sample at one tick.
// The artist marked parts of the art with thin lines of pure green (`GUIDE`). Most of them are under other art, but
// some show as specks (at Cirno's neck at 78 s). This mod makes those lines clear.
// Some bitmaps are redrawn at twice their size or more (`REDRAWN`), smoothed. The English mod puts its own pictures
// (text-free bitmaps and English words) in place of the same shapes: list this mod after it, so that its pictures
// win.
import type { LineStyle, Matrix, Rect, Rgba, Shape } from '../../src/format/doc';
import { defineMod } from '../../src/mod';
import type { Instance } from '../../src/play';
import { rect, shapeOf } from '../kit';

/** The redrawn bitmaps. */
const CAN = { width: 1472, height: 2120, file: 'bitmaps/22_hq.png' };
const SCROLL = { width: 1272, height: 856, file: 'bitmaps/456_hq.png', opaque: true };
/** The shapes of the redrawn bitmaps: the fill of bitmap `bitmap` becomes `image` in box `box` (twips).
 *  - The milk can (bitmap 22, 735 x 1059 px) in the big can (shape 23) and in the small can of the TV shop (shape 452):
 *    there the can of bitmap 451 (200 x 240 px) is the part from (26, 14) to (174, 227) px.
 *  - The old picture of the told tale (shape 457, bitmap 456, 638 x 429 px), without the box of its words. */
const REDRAWN: readonly { shape: number; bitmap: number; image: typeof CAN; box: Rect }[] = [
  { shape: 23, bitmap: 22, image: CAN, box: { xmin: -7350, xmax: 7350, ymin: -10590, ymax: 10590 } },
  { shape: 452, bitmap: 451, image: CAN, box: { xmin: -1480, xmax: 1480, ymin: -2120, ymax: 2140 } },
  { shape: 457, bitmap: 456, image: SCROLL, box: { xmin: -6370, xmax: 6370, ymin: -4290, ymax: 4290 } },
];

/** The characters of the 3D tweens without perspective: the Conagusuri logo (31, 4.7..7.1 s), the dotted ring of the
 *  credits (114, 16.5..27.1 s), the チルミルチルノ logo (139, 24.5..27.1 s), the red card of 最強 (429, 60.4..60.8 s)
 *  and Cirno in the red disc among the 9s (432, 60.8..61.7 s). */
const FLAT = new Set([31, 114, 139, 429, 432]);
/** The characters of the 3D tweens with a true perspective: the spell cards at 53 s (349), the ranking page at 70 s
 *  (496, flat in its first and last tick only) and the test paper at 83 s (661). */
const DEEP = new Set([349, 496, 661]);
/** The colour of the guide lines of the artist. */
const GUIDE: Rgba = [0, 255, 0, 255];

const isGuide = (l: LineStyle) => !l.fill && l.color.every((v, i) => v === GUIDE[i]);
const clear = (l: LineStyle): LineStyle => (isGuide(l) ? { ...l, color: [0, 255, 0, 0] } : l);

/** A perspective row smaller than this part of its w is no perspective. */
const EPS = 1e-9;

/** The transform of homography `h` when it has no perspective, else null. */
function affine(h: readonly number[]): Matrix | null {
  const w = h[8]!;
  if (!w || Math.abs(h[6]!) + Math.abs(h[7]!) > EPS * Math.abs(w)) return null;
  return { a: h[0]! / w, c: h[1]! / w, tx: h[2]! / w, b: h[3]! / w, d: h[4]! / w, ty: h[5]! / w };
}

/** Adds to `out` the depth paths of the objects below `n` under a 3D tween of `FLAT` (with their transform) or of
 *  `DEEP` (matrix null: the object gets `sharp`). */
function tweens(n: Instance, path: readonly number[], out: { path: number[]; matrix: Matrix | null }[]) {
  for (const c of n.children.values()) {
    const p = [...path, c.depth];
    if (c.persp && FLAT.has(c.char)) {
      const m = affine(c.persp);
      if (m) out.push({ path: p, matrix: m });
    } else if (c.persp && DEEP.has(c.char)) out.push({ path: p, matrix: null });
    if (c.children.size) tweens(c, p, out);
  }
}

export default defineMod({
  id: 'hq',
  title: 'HQ',
  movie: 'chirumiru',
  pen: 'exact',
  load: (define, doc, replace) => {
    for (const c of Object.values(doc.characters)) {
      if (c.kind === 'shape' && c.lines.some(isGuide)) replace(c.id, { ...c, lines: c.lines.map(clear) });
      else if (c.kind === 'morph' && c.lines.some((l) => isGuide(l.start) || isGuide(l.end))) {
        replace(c.id, { ...c, lines: c.lines.map((l) => ({ start: clear(l.start), end: clear(l.end) })) });
      }
    }
    const images = new Map([CAN, SCROLL].map((b) => [b, define({ kind: 'bitmap', id: 0, ...b }).id]));
    const redrawn = new Map(REDRAWN.map(({ shape, bitmap, image, box }) => {
      const s = shapeOf(doc, shape, 'chirumiru hq');
      const k = s.fills.findIndex((x) => x.type === 'bitmap' && x.bitmap === bitmap);
      if (k < 0) throw new Error(`chirumiru hq: shape ${shape} has no fill of bitmap ${bitmap}`);
      const matrix = { a: (box.xmax - box.xmin) / image.width, b: 0, c: 0, d: (box.ymax - box.ymin) / image.height, tx: box.xmin, ty: box.ymin };
      const hq: Shape = {
        ...s,
        bounds: box,
        fills: s.fills.map((x, i) => (i === k ? { type: 'bitmap', bitmap: images.get(image)!, matrix, repeat: false, smooth: true } : x)),
        paths: s.paths.map((p) => (p.kind === 'fill' && p.style === k ? { ...p, path: rect(box) } : p)),
      };
      return [shape, define(hq).id];
    }));
    const found: { path: number[]; matrix: Matrix | null }[] = [];
    return (_tick, f) => {
      f.swap(redrawn);
      found.length = 0;
      tweens(f.root, [], found);
      for (const { path, matrix } of found) {
        f.edit({ path }, (c) => {
          if (matrix) {
            c.matrix = matrix;
            c.persp = undefined;
          } else c.sharp = true;
        });
      }
    };
  },
});
