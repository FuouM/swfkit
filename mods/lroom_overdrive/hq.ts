// Overdrive in high quality: the movie shows some vector art as bitmaps that Flash made of it (cached snapshots,
// scaled up). The mod draws the vector art again in their place, at the same place and size.
// - The rows of Tewis under the moon (shape 168, a bitmap of 15 Tewis, 25 s and 84 s): 15 Tewis of the vector rows of
//   12 s (shape 89), 1186 twips apart, as the rows of 12 s place them (each Tewi over the one to its right).
// - The manga panel behind the game screen (shape 318, a bitmap of the panel, 58..67 s): the objects of the vector
//   panel as they are on its last tick (57.9 s), at the same place (the bitmap and the panel have the same box).
// The lines take the pen `exact` (Mod.pen). The pen of Flash Player moves a long upright or level line to the px grid
// when it is 1, 2 or 3 px wide. The outlines of the movie are 1 px of the stage (3 px at 1080p), so in a moving figure
// those lines went in steps of 1 px while the rest of the figure went in steps of 1/4 px.
import { defineMod } from '../../src/mod';
import { clipPlayback } from '../../src/play';
import { children, composer, kid } from '../kit';

/** The bitmap row of Tewis and the vector Tewi. */
const ROW = 168;
const TEWI = 89;
/** The Tewis of a row, their distance and the place of the first one (twips, the space of the row: the left edge of
 *  the bitmap is the left edge of the first Tewi, the row is centred on y 0). */
const COUNT = 15;
const STEP = 1186;
const FIRST_X = -9210 + 908;
const Y = -127;

/** The bitmap of the manga panel, the last tick of the vector panel, and the root depths of its objects (masks,
 *  frame, art and words). */
const PANEL = 318;
const PANEL_TICK = 3473;
const PANEL_DEPTHS = [1, 2, ...Array.from({ length: 17 }, (_, i) => 46 + i)];

export default defineMod({
  id: 'hq',
  title: 'HQ (vector art)',
  movie: 'lroom_overdrive',
  pen: 'exact',
  load: (define, doc) => {
    const row = Array.from({ length: COUNT }, (_, i) => kid(TEWI, COUNT - i, { matrix: { a: 1, b: 0, c: 0, d: 1, tx: FIRST_X + STEP * i, ty: Y } }));
    const pb = clipPlayback(doc), at = pb.player.at(pb.offset + PANEL_TICK);
    const panel = PANEL_DEPTHS.flatMap((d) => at.children.get(d) ?? []);
    const compose = composer(define, new Map([[ROW, children(row)], [PANEL, children(panel)]]));
    return (_tick, f) => compose(f);
  },
});
