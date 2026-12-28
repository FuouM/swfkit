// Ultimate Yakiniku Restaurant in 16:9. The movie draws its picture between a top bar ("Lyric on") and a lower bar with
// the lyric line: the picture is 480 x 313 px (y 23..336). The mod removes the bars and shows a 16:9 box of the height
// of the picture: the whole picture and 38 px more on each side. The lyric line moves up into the bottom of the
// picture, with a dark rim round its white edge.
// The backgrounds end a few px outside the stage: sides.ts makes them longer. Flashes, veils and pictures that sweep
// over the whole stage grow to the 16:9 box here.
import type { Matrix } from '../../src/format/doc';
import { box, mul } from '../../src/geom';
import { defineMod, type Box } from '../../src/mod';
import { blankLoader } from '../iosys_toho9_sansuukyoushitsu/fit';
import { shapeOf } from '../kit';
import { backgrounds, sides } from './sides';
import { LINES, LYRIC, LYRIC_ON, rimmed, SWITCH } from './sub';

/** The 16:9 box round the picture (twips): the height of the picture (y 23..336 px), 38 px more on each side. */
const WIDE: Box = { x: -764, y: 460, width: 11128, height: 6260 };
/** The bars, the empty mask on them and the cover of the area round the stage (root depths). */
const FRAME: readonly number[] = [175, 198, 200];
/** The move of the lyric line from the lower bar into the picture (twips). */
const LIFT = -520;

/** The shot where Komachi holds up the order of the court: the paper fills the height of the picture, and the lyric line
 *  would be on its last lines. The box goes down to the bottom of the lower bar (the movie has the art there), and the
 *  line stays at its place under the paper. */
const ORDER = { from: 2958, to: 3004 } as const;
const ORDER_HEIGHT = 6780;
const ORDER_BOX: Box = { x: Math.round(4800 - (ORDER_HEIGHT * 8) / 9), y: 460, width: Math.round((ORDER_HEIGHT * 16) / 9), height: ORDER_HEIGHT };
const inOrder = (tick: number): boolean => tick >= ORDER.from && tick <= ORDER.to;

/** Credits at the bottom of the picture that move up over the lyric line: their shape ids and the move (twips). */
const CREDITS: ReadonlyMap<number, number> = new Map([[88, -400], [89, -400]]);

/** Shapes that cover the whole stage and end just outside it (shape ids): flashes, the glow at the edge of the picture
 *  with the hearts, the red light of the fire, the grain that sweeps over a cut. They grow about the middle of the stage
 *  by this factor. */
const VEILS: ReadonlyMap<number, number> = new Map([[25, 1.16], [898, 1.16], [989, 1.16], [981, 1.16], [982, 1.16], [983, 1.16], [1185, 1.12], [376, 1.2]]);

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'iosys_toho11_kyuukyokuyakinikurestaurant',
  stage: WIDE,
  clip: { x: ORDER_BOX.x, y: WIDE.y, width: ORDER_BOX.width, height: ORDER_BOX.height },
  view: (tick) => (inOrder(tick) ? ORDER_BOX : WIDE),
  load: (define, doc, replace) => {
    const loader = blankLoader(define);
    backgrounds(doc, replace);
    // the lines of the `english` mod have the rim already: they are lettering, with edges as lines
    for (const id of LINES) if (doc.characters[id] && !shapeOf(doc, id, 'wide').lines.length) replace(id, rimmed(shapeOf(doc, id, 'wide')));
    const lines = new Set(LINES), more = sides(doc);
    const veils = new Set(VEILS.keys()), credits = new Set(CREDITS.keys());
    return (tick, f) => {
      loader(tick, f);
      // without the lyric line (the `clean` mod) the credits stay where the movie has them
      const lyrics = f.at(LYRIC_ON) !== undefined;
      for (const d of FRAME) f.remove({ path: [d] });
      f.remove({ path: [SWITCH] });
      if (!inOrder(tick)) f.edit({ path: [LYRIC], char: lines }, (c) => { c.matrix = { ...c.matrix, ty: c.matrix.ty + LIFT }; });
      if (lyrics) f.edit({ char: credits }, (c) => { c.matrix = { ...c.matrix, ty: c.matrix.ty + CREDITS.get(c.char)! }; });
      f.edit({ char: veils }, (c) => {
        const ch = doc.characters[c.char];
        const b = ch && 'bounds' in ch ? box(c.matrix, ch.bounds) : undefined;
        if (!b || b.xmax - b.xmin < 8000) return;
        const k = VEILS.get(c.char)!, grow: Matrix = { a: k, b: 0, c: 0, d: 1, tx: 4800 * (1 - k), ty: 0 };
        c.matrix = mul(grow, c.matrix);
      });
      more(tick, f);
    };
  },
});
