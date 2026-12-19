// A test chart for the bitmap that Flash Player keeps of an object with filters (or cacheAsBitmap) while the object
// moves. bun tools/charts/ccharts.ts
// Writes cchart.swf: 160 x 672 px, 16 frames, 24 rows of 28 px. Each row has one blue square of
// 12 px (its own -6..6) that starts with its centre at x = 20 px + its phase, y = the row centre + its phase. The
// glow is red (blur 4, strength 2), so the blue channel has the square alone and the red channel has the glow.
// The last rows have a green mark of 4 px on the square (x 0..4, y -2..2): a child that the timeline of the object
// removes and places, so the green channel shows which content the bitmap of the object holds.
import { out } from './out';
import { Movie, glowFilter, type Mat, type Path } from './swfw';

const PX = 20, N = 16, ROW = 28;
const BLUE = [0, 0, 255, 255], RED = [255, 0, 0, 255];
const m = new Movie(160, 672, 12, [0, 0, 0]);
const box = (x: number, y: number, w: number, h: number): Path => ({ fill: 1, line: 0, from: [x, y], pts: [[x + w, y], [x + w, y + h], [x, y + h], [x, y]] });
const sq = m.shape({ fills: [BLUE], lines: [], paths: [box(-6 * PX, -6 * PX, 12 * PX, 12 * PX)] });
const glow = [glowFilter(RED, 4, 4, 2)];
/** A sprite that holds the square with the glow (the filter is on the child). */
const inner = m.sprite([{ id: sq, m: { tx: 0, ty: 0 }, filters: glow }]);
const mark = m.shape({ fills: [[0, 255, 0, 255]], lines: [], paths: [box(0, -2 * PX, 4 * PX, 4 * PX)] });
const mark2 = m.shape({ fills: [[0, 128, 0, 255]], lines: [], paths: [box(0, -2 * PX, 4 * PX, 4 * PX)] });
const O = { tx: 0, ty: 0 };
/** The frames where the mark changes (CCHART_EV=a,b,c gives other frames for a test). */
const EV = (process.env.CCHART_EV ?? '4,8,12').split(',').map(Number);
/** The square with a mark that is removed alone at the first and third frame of EV and placed again at the second. */
const blinker = m.timeline(Array.from({ length: N }, (_, k) =>
  k === 0 ? [{ depth: 1, id: sq, m: O }, { depth: 2, id: mark, m: O }] : !EV.includes(k) ? [] : EV.indexOf(k) % 2 ? [{ depth: 2, id: mark, m: O }] : [{ depth: 2, remove: true }]));
/** The square with a mark that another mark replaces at the frames of EV. */
const swapper = m.timeline(Array.from({ length: N }, (_, k) =>
  k === 0 ? [{ depth: 1, id: sq, m: O }, { depth: 2, id: mark, m: O }] : EV.includes(k) ? [{ depth: 2, remove: true }, { depth: 2, id: EV.indexOf(k) % 2 ? mark : mark2, m: O }] : []));

interface Row { what: string; id: number; filters?: number[][]; cache?: boolean; fresh?: boolean; at: (k: number) => Mat; alpha?: (k: number) => number }
/** Twips: the start phase and the step of a frame. */
const slide = (px: number, py: number, dx: number, dy: number, s = 1) => (k: number): Mat =>
  ({ tx: 20 * PX + px + dx * k, ty: py + dy * k, ...(s !== 1 ? { sx: s, sy: s } : {}) });
export const rows: Row[] = [
  { what: 'plain, x + 0.35 px a frame', id: sq, at: slide(0, 0, 7, 0) },
  { what: 'glow, x + 0.35', id: sq, filters: glow, at: slide(0, 0, 7, 0) },
  { what: 'glow, y + 0.35', id: sq, filters: glow, at: slide(0, 0, 0, 7) },
  { what: 'glow, phase 0.25 0.25, x + 0.35', id: sq, filters: glow, at: slide(5, 5, 7, 0) },
  { what: 'glow, phase 0.4 0.4, x + 1', id: sq, filters: glow, at: slide(8, 8, 20, 0) },
  { what: 'glow, x + 3.3', id: sq, filters: glow, at: slide(0, 0, 66, 0) },
  { what: 'cacheAsBitmap, x + 0.35', id: sq, cache: true, at: slide(0, 0, 7, 0) },
  { what: 'glow, phase 0.4 0.4, scale 1 + 0.01 k', id: sq, filters: glow, at: (k) => ({ tx: 20 * PX + 8, ty: 8, sx: 1 + 0.01 * k, sy: 1 + 0.01 * k }) },
  { what: 'glow, phase 0.4 0.4, still', id: sq, filters: glow, at: slide(8, 8, 0, 0) },
  { what: 'glow, scale 0.5547, x + 0.35', id: sq, filters: glow, at: slide(0, 0, 7, 0, 0.5547) },
  { what: 'glow, placed new each frame, x + 0.35', id: sq, filters: glow, fresh: true, at: slide(0, 0, 7, 0) },
  { what: 'glow on the child of a sprite that moves x + 0.35', id: inner, at: slide(0, 0, 7, 0) },
  { what: 'glow, x + 0.35 and y + 0.15', id: sq, filters: glow, at: slide(0, 0, 7, 3) },
  { what: 'glow, x - 0.35 from phase 0.5', id: sq, filters: glow, at: (k) => ({ tx: 60 * PX + 10 - 7 * k, ty: 10 }) },
  { what: 'glow, a child blinks, phase 0.4 0.4, still', id: blinker, filters: glow, at: slide(8, 8, 0, 0) },
  { what: 'glow, a child blinks, x + 0.35', id: blinker, filters: glow, at: slide(0, 0, 7, 0) },
  { what: 'glow, a child is replaced, x + 0.35', id: swapper, filters: glow, at: slide(0, 0, 7, 0) },
  { what: 'glow, half off the stage at the left, x + 0.35', id: sq, filters: glow, at: (k) => ({ tx: -2 * PX + 7 * k, ty: 0 }) },
  { what: 'glow, half off the left, x + 0.85 to frame 8, then still', id: sq, filters: glow, at: (k) => ({ tx: -2 * PX + 17 * Math.min(k, 8), ty: 0 }) },
  { what: 'glow, half off the right, x - 0.35', id: sq, filters: glow, at: (k) => ({ tx: 158 * PX - 7 * k, ty: 0 }) },
  { what: 'no filter, half off the left, x + 0.35', id: sq, at: (k) => ({ tx: -2 * PX + 7 * k, ty: 0 }) },
  { what: 'glow, alpha 256 - 8k, phase 0.4 0.4, still', id: sq, filters: glow, at: slide(8, 8, 0, 0), alpha: (k) => 256 - 8 * k },
  { what: 'glow, alpha 256 - 8k, x + 0.35', id: sq, filters: glow, at: slide(0, 0, 7, 0), alpha: (k) => 256 - 8 * k },
  { what: 'glow, alpha steps at frames 4, 8, 12, x + 0.35', id: sq, filters: glow, at: slide(0, 0, 7, 0), alpha: (k) => 256 - 32 * (k >> 2) },
];

type Frame = Parameters<Movie['timeline']>[0][number];
const frames: Frame[] = [];
for (let k = 0; k < N; k++) {
  frames.push(rows.flatMap((r, j): Frame => {
    const at = r.at(k), mat: Mat = { ...at, ty: at.ty + (j * ROW + ROW / 2) * PX }, depth = j + 1;
    const place = { depth, id: r.id, m: mat, ...(r.filters ? { filters: r.filters } : {}), ...(r.cache ? { cache: true } : {}), ...(r.alpha ? { alpha: r.alpha(k) } : {}) };
    if (k === 0) return [place];
    return r.fresh ? [{ depth, remove: true }, place] : [{ depth, m: mat, ...(r.alpha ? { alpha: r.alpha(k) } : {}) }];
  }));
}
m.hold(m.timeline(frames), N);

await Bun.write(out('cchart.swf'), m.bytes());
await Bun.write(out('cchart.json'), JSON.stringify({ frames: N, row: ROW, rows: rows.map((r) => r.what) }, null, 1));
console.log(`cchart.swf: ${N} frames, ${rows.length} rows`);
