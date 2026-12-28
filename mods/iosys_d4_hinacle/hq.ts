// Miracle∞Hinacle in high quality: the movie has two pieces of flat vector art as bitmaps, which get soft edges and steps when
// the player shows them larger. The mod draws them as vectors at the same place and size.
// - The zodiac behind Hina (shape 93, bitmap 92; 2 s, 145 s and 182 s): `zodiac.ts`.
// - The arrows that fly by (shape 438, bitmap 437; 49 s and 170 s): one arrow in three sizes, white rims under pink arrows. The
//   measures and the places are from a fit against the px of the bitmap.
// The third bitmap of the movie is the texture of paper over the picture. The mod `smooth` takes it away.
import type { DrawPath, LineStyle, PathData, Rgba, Shape } from '../../src/format/doc';
import { defineMod } from '../../src/mod';
import { mapPath } from '../kit';
import { zodiac } from './zodiac';

const ZODIAC = 93, ARROWS = 438;

const PINK: Rgba = [253, 178, 205, 255], WHITE: Rgba = [255, 255, 255, 255];
/** The largest arrow: three round strokes from its tip at (0, 0). The width of the strokes, and of the rim on each side (twips). */
const ARROW: PathData = [0, 750, -750, 1, 0, 0, 1, 750, 750, 0, 0, 0, 1, 2400, 0];
const WIDTH = 540, RIM = 160;
/** The bitmap has each arrow twice, this far apart (twips). */
const PERIOD = 17784;
/** The tips of the arrows by size (twips, in the space of the shape). */
const SIZES: readonly { k: number; at: readonly (readonly [number, number])[] }[] = [
  {
    k: 1, at: [
      [-4775, -5009], [-11039, -4539], [-15879, -4259], [-8479, -3609], [-1044, -3074], [-12699, -1564], [-4379, -1074], [-1654, -214], [-8479, 206],
      [-5389, 701], [-17309, 1181], [-11489, 2446], [-3304, 3006], [-8659, 3231], [-15579, 3786], [-12429, 4196], [-4605, 4941],
    ],
  },
  {
    k: 0.75, at: [
      [-570, -5064], [-3410, -3599], [-14105, -2959], [-5060, -2564], [-9955, -2249], [-17686, -1544], [-7680, -1534], [-10866, -269], [-15255, -179],
      [-12335, 961], [-2506, 1271], [-7330, 1596], [-14586, 1976], [-5800, 2666], [-17866, 3176], [-7060, 4516], [-19266, 4707], [-9475, 4707],
      [-14376, 5096],
    ],
  },
  {
    k: 0.5, at: [
      [-6460, -4604], [-1974, -4509], [-12840, -4294], [-5450, -3649], [-12110, -3504], [-11450, -2709], [-6880, -2604], [-2614, -2549],
      [-16130, -2459], [-14870, -1919], [-1755, -1739], [-9210, -1124], [-14330, -1099], [-16650, -709], [-6060, -674], [-12920, -139], [-13990, 721],
      [-10020, 761], [-9060, 1581], [-4064, 1716], [-18525, 2051], [-16090, 2396], [-13170, 2886], [-4845, 3566], [-17135, 4296], [-16320, 5096],
      [-7880, 5576],
    ],
  },];

function arrows(): Shape {
  const line = (width: number, color: Rgba): LineStyle => ({
    width, color, startCap: 'round', endCap: 'round', join: 'round', miter: 3, noHScale: false, noVScale: false, pixelHinting: false, noClose: false,
  });
  const paths = SIZES.map(({ k, at }) => at.flatMap(([x, y]) => [0, PERIOD].flatMap((dx) => mapPath(ARROW, (px, py) => [Math.round(x + dx + px * k), Math.round(y + py * k)]))));
  // all rims are under all arrows
  const layer = (first: number): DrawPath[] => paths.map((path, i) => ({ kind: 'line', style: first + i, path }));
  return {
    kind: 'shape', id: 0, bounds: { xmin: -19570, xmax: 19570, ymin: -6170, ymax: 6170 }, fills: [],
    lines: [...SIZES.map(({ k }) => line((WIDTH + 2 * RIM) * k, WHITE)), ...SIZES.map(({ k }) => line(WIDTH * k, PINK))],
    paths: [...layer(0), ...layer(SIZES.length)],
  };
}

export default defineMod({
  id: 'hq',
  title: 'HQ (vector art)',
  movie: 'iosys_d4_hinacle',
  load: (_define, doc, replace) => {
    for (const [id, make] of [[ZODIAC, zodiac], [ARROWS, arrows]] as const) if (doc.characters[id]) replace(id, make());
    return () => {};
  },
});
