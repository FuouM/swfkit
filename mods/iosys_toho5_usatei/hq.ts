// Usatei in high quality: the movie shows some vector art as bitmaps that Flash made of it (cached snapshots). The mod
// draws the vector art again in their place, at the same place and size.
// - The words that fly as shots at 90..93 s (shape 8362, a bitmap of 18 rows of words): the vector rows of 88..91 s
//   (てゐてゐ… 8340, (・x・)… 8342, うさうさ… 8344) at the places and in the order of the bitmap. The places come from a
//   match of the vector rows against the bitmap (whole pixels).
import { defineMod } from '../../src/mod';
import { children, composer, kid } from '../kit';

/** The bitmap of the rows of words. Its pixel (x, y) is at (20 x + X0, 20 y + Y0) twips in the space of the shape. */
const SHOTS = 8362;
const X0 = -10030, Y0 = -1760;
/** The rows: the shape and the place of its origin (bitmap pixels), from the bottom row to the top row. */
const ROWS: [number, number, number][] = [
  [8340, 601, 162], [8340, 278, 56], [8344, 338, 161], [8340, 628, 121], [8340, 224, 101], [8342, 738, 139],
  [8342, 493, 71], [8342, 303, 58], [8344, 415, 67], [8340, 439, 15], [8344, 183, 86], [8340, 466, 35],
  [8342, 792, 17], [8342, 521, 124], [8342, 575, 125], [8344, 699, 110], [8344, 209, 141], [8344, 390, 15],
];

export default defineMod({
  id: 'hq',
  title: 'HQ (vector art)',
  movie: 'iosys_toho5_usatei',
  load: (define) => {
    const rows = ROWS.map(([char, x, y], i) => kid(char, i + 1, { matrix: { a: 1, b: 0, c: 0, d: 1, tx: X0 + x * 20, ty: Y0 + y * 20 } }));
    const compose = composer(define, new Map([[SHOTS, children(rows)]]));
    return (_tick, f) => compose(f);
  },
});
