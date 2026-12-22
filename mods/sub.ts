// The lyric line of a movie as lettering: every movie has a style of its own (font, colours, edges) that goes with its
// art. The `english` mods set their lines with `subtitle`; the `wide` mods give the Japanese lines the same look with
// `restyle` (letter.ts), because a line that lies on the picture needs an edge.
import type { Shape, SwfDoc } from '../src/format/doc';
import { textOf } from './kit';
import { fontsOf, lettering, restyle, type LetterStyle, type Paint } from './letter';

/** The style of a lyric line. `width`: the widest line (px). */
export interface SubStyle extends LetterStyle {
  width: number;
  /** The face of the words between `*` marks. */
  accent: Paint;
}

/** For the paths of a lyric line of two lines: how to set it as one line. */
const JOINED = new WeakMap<object, (width: number) => Shape>();

/** The two line lyric line `s` of `subtitle` as one line with the same middle, at most `width` px wide: a wide
 *  picture has the room, and one line covers less of it. Undefined for all other shapes. */
export const oneLine = (s: Shape, width: number): Shape | undefined => JOINED.get(s.paths)?.(width);

/** The lyric line `en` centred at `x` with its baseline at `y` (px, in the space of the text that it replaces). Words
 *  between `*` marks have the accent colour. A long line has a line break: the pair is a little smaller and centred about the place of one
 *  line. */
export function subtitle(en: string, x: number, y: number, style: SubStyle): Shape {
  const lines = en.split('\n').length;
  // which letters (spaces and line breaks do not count) are between the marks
  const hot: boolean[] = [];
  let on = false;
  for (const ch of en) {
    if (ch === '*') on = !on;
    else if (ch.trim()) hot.push(on);
  }
  const em = lines > 1 ? style.size * 0.9 : style.size, lead = em * 1.14;
  const shape = lettering(en.replaceAll('*', ''), {
    ...style, size: em, lead, baseline: true, x, y: y - ((lines - 1) * lead) / 2,
    faceOf: (i) => (hot[i] ? style.accent : style.face),
  });
  if (lines > 1) JOINED.set(shape.paths, (width) => subtitle(en.replaceAll('\n', ' '), x, y, { ...style, width }));
  return shape;
}

/** The lines `ids` of the movie (static texts) in the face and the edges of `style`, for `ModFrame.swap`. `bold`: the
 *  weight that the strokes of the font of the movie get (px). `define` adds the shapes. A character that the document
 *  does not have is left out. */
export function relook(define: (s: Shape) => Shape, doc: SwfDoc, ids: readonly number[], style: SubStyle, bold: number): Map<number, number> {
  const fonts = fontsOf(doc), out = new Map<number, number>();
  for (const id of ids) {
    if (doc.characters[id]) out.set(id, define(restyle(textOf(doc, id, 'lyric line'), fonts, { bold, face: style.face, edges: style.edges })).id);
  }
  return out;
}
