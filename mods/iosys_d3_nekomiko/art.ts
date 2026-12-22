// Vector art extensions at the 16:9 side edges for iosys_d3_nekomiko/wide.ts.
// Each helper continues the contours (twips) of the movie's own shapes past the cut at the side of the 4:3 stage, with
// the movie's own fills and lines.
import type { DrawPath, LineStyle, PathData, Rect, Shape } from '../../src/format/doc';
import { union } from '../../src/geom';
import { mapPath, pathBox, subpaths } from '../kit';
import { clipPath, extendEdge, movePath, withBounds } from './edges';

/** A contour or a part of one from text: `M x y`, `L x y`, `Q cx cy x y` (twips of the shape). */
function draw(text: string): number[] {
  const out: number[] = [];
  for (const [, op, nums] of text.matchAll(/([MLQ])([^MLQ]*)/g)) out.push('MLQ'.indexOf(op!), ...nums!.trim().split(/\s+/).map(Number));
  return out;
}

/** Shape `s` with the straight edges from `a` to `b` of path `index` (one or more segments) replaced by `chain` (text
 *  without a move, it must end at `b`). The movie cut its art with such edges at the side of the stage: the chain
 *  continues the art. */
function splice(s: Shape, index: number, a: readonly [number, number], b: readonly [number, number], chain: string): Shape {
  const p = s.paths[index]!;
  const ops = draw(chain);
  if (ops.at(-2) !== b[0] || ops.at(-1) !== b[1]) throw new Error(`the chain of path ${index} does not end at ${b.join(',')}`);
  const out: number[] = [];
  let x = NaN, y = NaN, done = false, skip = false;
  for (let k = 0; k < p.path.length;) {
    const n = p.path[k] === 2 ? 5 : 3;
    const nx = p.path[k + n - 2]!, ny = p.path[k + n - 1]!;
    if (!done && p.path[k] === 1 && x === a[0] && y === a[1]) skip = true;
    if (skip && p.path[k] !== 1) throw new Error(`the edge of path ${index} from ${a.join(',')} is not straight`);
    if (!skip) out.push(...p.path.slice(k, k + n));
    else if (nx === b[0] && ny === b[1]) {
      out.push(...ops);
      skip = false;
      done = true;
    }
    x = nx; y = ny; k += n;
  }
  if (!done) throw new Error(`path ${index} has no edge from ${a.join(',')} to ${b.join(',')}`);
  return withBounds(s, s.paths.map((q, i) => (i === index ? { ...q, path: out } : q)));
}

/** A new contour of the art: it draws after path `after` of the movie's shape, with a fill or a line style of it. */
interface Extra { after: number; kind: 'fill' | 'line'; style: number; path: string | PathData }

/** Shape `s` with the `extras`. The paths draw in order, so a later fill covers an earlier one. */
function insert(s: Shape, extras: readonly Extra[], lines: readonly LineStyle[] = []): Shape {
  const paths: DrawPath[] = s.paths.flatMap((p, i) => [
    p,
    ...extras.filter((e) => e.after === i).map((e): DrawPath => ({ kind: e.kind, style: e.style, path: typeof e.path === 'string' ? draw(e.path) : e.path })),
  ]);
  const bounds = paths.reduce<Rect>((b, p) => union(b, pathBox(p.path)) ?? b, s.bounds);
  return { ...s, lines: [...s.lines, ...lines], paths, bounds };
}

/** Shape `s` without the pieces of its ink lines that `shouldDrop` accepts (the two ends of a piece): the lines that
 *  the movie drew along a cut. */
function stripLines(s: Shape, shouldDrop: (cx: number, nx: number, cy: number, ny: number) => boolean): Shape {
  return {
    ...s,
    paths: s.paths.map((p) => (p.kind !== 'line' ? p : {
      ...p,
      path: (() => {
        const out: number[] = [];
        let cx = 0, cy = 0, needMove = false;
        for (let k = 0; k < p.path.length;) {
          const op = p.path[k]!, n = op === 2 ? 2 : 1;
          const nx = p.path[k + 1 + (n - 1) * 2]!, ny = p.path[k + 2 + (n - 1) * 2]!;
          if (op === 0 || shouldDrop(cx, nx, cy, ny)) {
            cx = nx; cy = ny; needMove = true;
          } else {
            if (needMove) { out.push(0, cx, cy); needMove = false; }
            out.push(...p.path.slice(k, k + 1 + n * 2));
            cx = nx; cy = ny;
          }
          k += 1 + n * 2;
        }
        return out;
      })(),
    })),
  };
}

/** 1. Marisa of the credits (ticks 412..452, shape 51). The movie cut her art at x = -3063 and x = 6641. Each fill
 *  that ends at a cut goes on past it: the hat and its band, the hair, the sleeve at the left, the tip of the brim at
 *  the right. The outline is a thick ink line under the fills, as wide as the ink rim of the movie's art. */
export function extendMarisa(s: Shape): Shape {
  const INK = s.lines.length;
  // the lower edge of the band of the hat, the outline of the hair from the sleeve up to the band, the tip of the brim
  const band = 'Q -3300 -1759 -3530 -1676 Q -4150 -1452 -4800 -1150';
  const cuff = 'Q -3200 3060 -3330 3180 Q -3440 3300 -3480 3760 Q -3720 3830 -3790 4120 Q -3820 4300 -3790 4448';
  const locks = 'Q -4200 3900 -4140 3350 Q -4060 2800 -3760 2440 Q -4250 2760 -4800 2700 L -4800 2480 '
    + 'Q -4050 2470 -3640 2080 Q -3410 1861 -3420 1400 Q -3430 900 -3560 300 Q -3610 50 -3600 -150 '
    + 'Q -3690 500 -3650 1150 Q -3913 820 -3938 130 Q -3950 -200 -3920 -560 Q -3800 -1150 -3530 -1676';
  const tip = 'Q 6960 -950 7150 -640 Q 7205 -552 7130 -500 Q 6900 -380 6641 -279';
  let out = stripLines(s, (cx, nx) => (cx <= -3050 && nx <= -3050) || (cx >= 6600 && nx >= 6600));
  // left: the hat above its band, the band (wider than it shows: the hat, the hair and the underside cover it)
  out = splice(out, 6, [-3063, -1935], [-3063, -2952], 'Q -3300 -1850 -3530 -1767 Q -4150 -1543 -4800 -1241 L -4800 -2952 L -3063 -2952');
  out = splice(out, 5, [-3063, -1844], [-3063, -1935], 'L -3063 -1800 L -4800 -1100 L -4800 -1300 L -3075 -1990 L -3063 -1935');
  out = splice(out, 9, [-3063, 3235], [-3063, -1844], `${cuff} L -3990 4448 ${locks} Q -3300 -1759 -3063 -1844`);
  // the sleeve ends in a cuff, and its shade ends at the fold
  out = splice(out, 4, [-3063, 3545], [-3063, 3235], 'L -3063 4448 L -3790 4448 Q -3820 4300 -3790 4120 Q -3720 3830 -3480 3760 Q -3440 3300 -3330 3180 Q -3200 3060 -3063 3235');
  out = splice(out, 10, [-3063, 4448], [-3063, 4005], 'L -3330 4448 Q -3330 4100 -3200 3905 L -3063 4005');
  out = splice(out, 10, [-3063, 4005], [-3063, 3545], 'L -3200 3905 Q -3140 3700 -3063 3545');
  // right: the top of the brim, its band, the underside and the rim meet at the tip
  out = splice(out, 3, [6641, -1264], [6641, -816], 'Q 6960 -950 7150 -640 L 6641 -816');
  out = splice(out, 5, [6641, -816], [6641, -775], 'L 7150 -640 L 7150 -560 L 6641 -700 L 6641 -775');
  out = splice(out, 8, [6641, -775], [6641, -451], 'Q 6900 -675 7135 -615 Q 6880 -535 6641 -451');
  out = splice(out, 6, [6641, -451], [6641, -279], 'Q 6880 -535 7135 -615 L 7150 -640 Q 7205 -552 7130 -500 Q 6900 -380 6641 -279');
  return insert(out, [
    { after: 0, kind: 'line', style: INK, path: `M -3790 4448 L -3990 4448 ${locks}` },
    { after: 0, kind: 'line', style: INK, path: 'M -3500 290 L -4800 -220' },
    { after: 0, kind: 'line', style: INK, path: `M 6641 -1264 ${tip}` },
    // the underside of the brim and its dark rim, behind the hair
    { after: 8, kind: 'fill', style: 8, path: `M -3530 -1676 Q -4150 -1452 -4800 -1150 L -4800 -420 L -3500 90 L -3400 90 L -3400 -1700 L -3530 -1676` },
    { after: 8, kind: 'fill', style: 6, path: 'M -3500 90 L -4800 -420 L -4800 -220 L -3500 290 L -3500 90' },
    // the light of the hair: the outer locks below the shade of the hat
    {
      after: 9, kind: 'fill', style: 1,
      path: 'M -3920 -560 Q -3950 -200 -3938 130 Q -3913 820 -3650 1150 Q -3690 500 -3600 -150 Q -3610 50 -3560 300 '
        + 'Q -3430 900 -3420 1400 Q -3410 1861 -3640 2080 Q -4050 2470 -4800 2480 L -4800 2700 Q -4250 2760 -3760 2440 '
        + 'Q -4060 2800 -4140 3350 Q -4200 3900 -3990 4448 L -3790 4448 Q -3820 4300 -3790 4120 Q -3720 3830 -3480 3760 '
        + 'Q -3390 3500 -3400 3200 Q -3420 2600 -3330 1800 Q -3250 1100 -3230 300 Q -3215 -300 -3260 -745 Q -3600 -690 -3920 -560',
    },
    // thin ink lines: the band, the hair on the hat, the rim, the parting of the locks, the cuff and the fold
    { after: 11, kind: 'line', style: 0, path: `M -3063 -1844 ${band}` },
    { after: 11, kind: 'line', style: 0, path: 'M -3530 -1676 Q -3800 -1150 -3920 -560 Q -3950 -200 -3938 130' },
    { after: 11, kind: 'line', style: 0, path: 'M -3944 -84 L -4800 -420' },
    { after: 11, kind: 'line', style: 0, path: 'M -3600 -150 Q -3590 -700 -3400 -1150' },
    { after: 11, kind: 'line', style: 0, path: `M -3063 3235 ${cuff}` },
    { after: 11, kind: 'line', style: 0, path: 'M -3063 4005 L -3200 3905' },
    { after: 11, kind: 'line', style: 0, path: 'M 6641 -775 Q 6900 -675 7135 -615 Q 6880 -535 6641 -451' },
  ], [{ ...s.lines[0]!, width: 60 }]);
}

/** 2a. The sky, the clouds and the hills behind the shrine (ticks 719..1215, shape 187). The hills end at the right in
 *  a cut edge: the ridge goes on and falls slowly, with its ink rim, the shaded fold and the two dark slopes at its
 *  foot. The two clouds that leave the picture at the right get longer: their round ends came into the box. */
export function extendHills(s: Shape): Shape {
  let out = splice(s, 13, [4033, -2484], [4420, 903], 'Q 4500 -2512 4900 -2380 Q 5200 -2280 5450 -2292 Q 5950 -2315 6350 -2060 Q 6700 -1840 7600 -1700 L 7600 903 L 4420 903');
  out = splice(out, 15, [4071, -2143], [4159, -1374], 'L 7600 -1500 L 7600 -1330 L 6100 -1420 Q 5500 -1330 4900 -1440 Q 4500 -1510 4159 -1374');
  out = splice(out, 15, [4038, -2434], [4050, -2333], 'Q 4500 -2462 4900 -2330 Q 5200 -2230 5450 -2242 Q 5950 -2265 6350 -2010 Q 6700 -1790 7600 -1650 L 7600 -1500 L 4071 -2143 L 4050 -2333');
  // the fold ends in a point
  out = splice(out, 16, [4050, -2333], [4071, -2143], 'Q 4500 -2310 4820 -2130 Q 4450 -2170 4071 -2143');
  out = splice(out, 18, [4159, -1374], [4180, -1194], 'Q 4500 -1510 4900 -1440 Q 5500 -1330 6100 -1420 L 7600 -1330 L 7600 -1140 Q 5700 -1120 5000 -1240 Q 4550 -1310 4180 -1194');
  out = splice(out, 19, [4180, -1194], [4450, 1161], 'Q 4550 -1310 5000 -1240 Q 5700 -1120 7600 -1140 L 7600 1161 L 4450 1161');
  const longer = (from: number, to: number, x0: number, dx: number, dy: number) => {
    out = withBounds(out, out.paths.map((p, i) => (i < from || i > to ? p : {
      ...p,
      path: subpaths(p.path).flatMap((c) => (pathBox(c).xmax < 2000 ? c : mapPath(c, (x, y) => (x > x0 ? [x + dx, y + dy] : [x, y])))),
    })));
  };
  longer(1, 6, 3700, 1600, -560);
  longer(7, 12, 3500, 1600, -760);
  return out;
}

/** 2b. The shrine, its bushes and the ground (ticks 719..1013, shape 188). Two equal groups of bushes, one the mirror
 *  of the other, stand at the sides (paths 0..24), and the outer mound of each ends in a cut edge. The movie's other
 *  group goes on from the top of that mound. The ground and the paths go on in their own directions. */
export function extendShrine(s: Shape): Shape {
  const BUSHES = 24;
  /** The top of the outer mound at the right and at the left. */
  const RIGHT = 5571, LEFT = -5126;
  const ground = extendEdge(extendEdge(s, 1, 5679, 4000, (k) => k > BUSHES), -1, -4950, 4000, (k) => k > BUSHES);
  const paths: DrawPath[] = [];
  for (let i = 0; i <= BUSHES; i++) {
    const p = s.paths[i]!;
    /** The other group, moved by `dx`, past the top of the mound (nothing for a path of the group on this side). */
    const copy = (dir: -1 | 1, dx: number, x: number): DrawPath[] => {
      const c = clipPath(movePath(p, dx), dir, x);
      return c.path.length && (dir > 0 ? pathBox(c.path).xmin : -pathBox(c.path).xmax) < 9000 ? [c] : [];
    };
    // the copy first: the movie's bushes cover its first px
    paths.push(...copy(1, RIGHT - LEFT, RIGHT - 10), ...copy(-1, LEFT - RIGHT, LEFT + 10), clipPath(clipPath(p, -1, RIGHT), 1, LEFT));
  }
  return withBounds(ground, [...paths, ...ground.paths.slice(BUSHES + 1)]);
}

/** 3. The thought bubble over the veranda (ticks 1442..1500): the scallops of its rim go on past both sides of the
 *  stage in the mask of the room (306), in the ink line (308) and in the light over the room (316). */
const BUBBLE_LEFT = 'Q -5270 -6410 -5400 -7250 Q -5900 -6820 -7000 -6900';
const BUBBLE_RIGHT = 'Q 5760 -3360 6120 -3330 Q 6750 -3290 6850 -3960';
export function extendBubbleMask(s: Shape): Shape {
  const out = splice(s, 0, [-4720, 3639], [-4720, -5795], 'L -7000 3639 L -7000 -6900 Q -5900 -6820 -5400 -7250 Q -5270 -6410 -4720 -5795');
  return splice(out, 0, [5539, -3467], [5539, 3639], `${BUBBLE_RIGHT} L 6850 3639 L 5539 3639`);
}
export function extendBubbleRim(s: Shape): Shape {
  return insert(s, [
    { after: 0, kind: 'line', style: 0, path: `M -4720 -5795 ${BUBBLE_LEFT}` },
    { after: 0, kind: 'line', style: 0, path: `M 5538 -3468 ${BUBBLE_RIGHT}` },
  ]);
}
export function extendVerandaLight(s: Shape): Shape {
  const out = splice(s, 0, [-4840, 3399], [-4939, -5995], 'L -7000 3399 L -7000 -6900 Q -5900 -6820 -5400 -7250 Q -5270 -6410 -4939 -5995');
  return splice(out, 0, [4479, -2800], [4539, 3399], 'L 7000 -2800 L 7000 3399 L 4539 3399');
}

/** 3b. The room behind the veranda (ticks 1442..1500, shape 307): its walls and planks go on at both sides. The paper
 *  door ends at the right in the post at its edge (x 5420..5599): the next door starts with that post, and shows its
 *  first column of panes, a copy of the first column of the movie's door. */
export function extendVeranda(s: Shape): Shape {
  const FROM = 1870, TO = 3180, EDGE = 5580, FOOT = 1030;
  /** The fills of the door: the wood, the paper, and the shades of the wood on the paper and on itself. */
  const DOOR = new Set([6, 7, 8, 9, 10]);
  const wide = extendEdge(extendEdge(s, 1, EDGE, 4000), -1, -4730, 4000);
  const dx = 5420 - FROM;
  const column = s.paths.flatMap((p, i): Extra[] => {
    if (!DOOR.has(i)) return [];
    const door = { ...p, path: subpaths(p.path).filter((c) => pathBox(c).ymax <= FOOT).flat() };
    const c = clipPath(clipPath(movePath(door, dx), 1, EDGE), -1, TO + dx);
    return c.path.length ? [{ after: s.paths.length - 1, kind: c.kind, style: c.style, path: c.path }] : [];
  });
  return insert(wide, column);
}

/** 4. The sea with its layers (ticks 1442..1600, shape 321). Each wave that the movie cut at the side goes on in its
 *  own direction to its next crest or trough. */
export function extendSea(s: Shape): Shape {
  // The boundaries at the right (from the cut out to x 7600) and at the left (out to -7600), top down: the foam and
  // the water under it, then the lower edge of each layer. `there` runs outwards, `back` runs back to the cut.
  const wave = (x0: number, y0: number, cx1: number, cy1: number, x1: number, y1: number, cx2: number, cy2: number, x2: number, y2: number) => ({
    there: `Q ${cx1} ${cy1} ${x1} ${y1} Q ${cx2} ${cy2} ${x2} ${y2}`,
    back: `Q ${cx2} ${cy2} ${x1} ${y1} Q ${cx1} ${cy1} ${x0} ${y0}`,
    end: [x2, y2] as const,
  });
  type Wave = ReturnType<typeof wave>;
  const right: Record<string, Wave> = {
    foam: wave(5846, -7314, 6170, -7104, 6500, -7100, 7050, -7090, 7600, -7500),
    water: wave(5846, -7047, 6170, -6837, 6500, -6833, 7050, -6823, 7600, -7233),
    deep: wave(6042, -3794, 6500, -3782, 6850, -4070, 7200, -4360, 7600, -4400),
    grey: wave(6042, -1410, 6400, -1677, 6800, -1700, 7250, -1720, 7600, -1450),
    blue: wave(6042, -388, 6420, -295, 6850, -80, 7200, 95, 7600, 110),
    green: wave(6042, 1714, 6240, 1400, 6600, 1310, 7050, 1200, 7600, 1420),
    lime: wave(6042, 4612, 6420, 4752, 6850, 4980, 7200, 5160, 7600, 5180),
    sand: wave(6042, 5402, 6400, 5550, 6800, 5650, 7200, 5745, 7600, 5700),
    foot: wave(6042, 7799, 6400, 7970, 6800, 7980, 7250, 7990, 7600, 7720),
  };
  const left: Record<string, Wave> = {
    foam: wave(-5863, -8259, -6080, -8530, -6500, -8560, -7000, -8595, -7600, -8150),
    water: wave(-5863, -7992, -6080, -8263, -6500, -8293, -7000, -8328, -7600, -7883),
    deep: wave(-5863, -5334, -6200, -5590, -6600, -5640, -7100, -5700, -7600, -5350),
    grey: wave(-5881, -1647, -6300, -1864, -6700, -1900, -7150, -1940, -7600, -1700),
    blue: wave(-5881, -1014, -6300, -937, -6700, -720, -7100, -500, -7600, -470),
    green: wave(-5881, 1362, -6250, 1325, -6650, 1470, -7100, 1630, -7600, 1950),
    sand: wave(-5881, 5130, -6100, 4855, -6500, 4780, -7000, 4690, -7600, 4980),
    foot: wave(-5881, 6404, -6040, 6205, -6400, 6205, -7000, 6205, -7600, 6500),
  };
  let out = s;
  /** Path `index` ends at the cut between `a` (reached first) and `b`: it goes out along `up` and back along `down`. */
  const side = (index: number, a: readonly [number, number], up: Wave, b: readonly [number, number], down: Wave) => {
    out = splice(out, index, a, b, `${up.there} L ${down.end.join(' ')} ${down.back}`);
  };
  const at = (x: number, y: number) => [x, y] as const;
  // the foam (white, over the whole height behind the layers) and the water
  out = splice(out, 0, [5846, -7314], [5846, -7047], `${right.foam!.there} L ${right.water!.end.join(' ')} ${right.water!.back}`);
  out = splice(out, 0, [-5863, -7992], [-5863, -8259], `${left.water!.there} L ${left.foam!.end.join(' ')} ${left.foam!.back}`);
  out = splice(out, 0, [6042, 7799], [6042, 8532], `${right.foot!.there} L 7600 8532 L 6042 8532`);
  out = splice(out, 0, [-5881, 8532], [-5881, 6404], `L -7600 8532 L ${left.foot!.end.join(' ')} ${left.foot!.back}`);
  // the water starts with a move at the cut: its last line closes it there
  out = splice(out, 1, [5846, -7047], [6042, -3794], `${right.water!.there} L ${right.deep!.end.join(' ')} ${right.deep!.back}`);
  out = splice(out, 1, [-5863, -5334], [-5863, -7992], `${left.deep!.there} L ${left.water!.end.join(' ')} ${left.water!.back}`);
  side(2, at(6042, -3794), right.deep!, at(6042, -1410), right.grey!);
  side(2, at(-5881, -1647), left.grey!, at(-5863, -5334), left.deep!);
  side(3, at(6042, -388), right.blue!, at(6042, 1714), right.green!);
  side(3, at(-5881, 1362), left.green!, at(-5881, -1014), left.blue!);
  side(4, at(6042, -1410), right.grey!, at(6042, -388), right.blue!);
  side(4, at(-5881, -1014), left.blue!, at(-5881, -1647), left.grey!);
  side(5, at(6042, 1714), right.green!, at(6042, 4612), right.lime!);
  side(5, at(-5881, 5130), left.sand!, at(-5881, 1362), left.green!);
  side(6, at(6042, 5402), right.sand!, at(6042, 7799), right.foot!);
  side(6, at(-5881, 6404), left.foot!, at(-5881, 5130), left.sand!);
  side(7, at(6042, 4612), right.lime!, at(6042, 5402), right.sand!);
  return out;
}

/** 5. Reimu of the shot "YEAH!!" (71.6 s, shape 385). Her red skirt ends in a cut at x 4383. The movie drew the outline
 *  of its hem past the cut: the red goes on under that line. The other lines past the cut are its guides. */
export function extendYeah(s: Shape): Shape {
  const HEM = 'Q 4838 1357 5146 1120 Q 5700 690 6200 100';
  const out = splice(s, 0, [4383, 1510], [4383, 2157], `${HEM} L 6200 2157 L 4383 2157`);
  const kept = withBounds(out, out.paths.map((p) => (p.kind !== 'line' ? p : {
    ...p, path: subpaths(p.path).filter((c) => pathBox(c).xmax < 4380 || c[1]! < 4380).flat(),
  })));
  // the ink rim and the white rim of the figure, as wide as the movie has them (in shape 379), go on along the hem
  const rim = (width: number, color: LineStyle['color']): LineStyle => ({ ...s.lines[0]!, width, color });
  const line = (from: string) => draw(`${from} ${HEM}`);
  const lines = [...kept.lines, rim(168, [255, 255, 255, 255]), rim(58, s.lines[0]!.color)];
  return withBounds({ ...kept, lines }, [
    { kind: 'line', style: lines.length - 2, path: line('M 4383 1510') },
    { kind: 'line', style: lines.length - 1, path: line('M 4170 1575 L 4316 1532 L 4383 1510') },
    ...kept.paths,
  ]);
}

/** 6. Reimu and the dango (ticks 3147..3237, shape 555). The movie cut her art at about x = -572, right of her left
 *  eye. The hair at her side with its tube, the cheek and the eye are those of her other side, mirrored about the middle
 *  of the face, under the movie's fills; the top of the head and the fringe are drawn here. Her right hand is on her cheek, so the mirrored art goes without the hand, and the cheek,
 *  the jaw, the hair behind them, the shoulder and the vest are drawn here. */
export function extendDangoReimu(s: Shape): Shape {
  /** The x of the middle of the face: between the eyes, through the blush and the tie. */
  const AXIS = -160;
  /** The ink lines along the cut, each as the y of its two ends. */
  const CUT = new Set(['-1829,-67', '-3176,-3797', '-1900,-3176', '1093,1510', '1093,306', '-67,155', '-1900,-1829', '-77,-67', '-73,-77']);
  // the edge of the face from the mirrored cheek to the jaw at the cut, the top of the vest, the top of the bare
  // shoulder (the hair lies on both), the outer edge of the vest
  /** The outline of the head from the left up to the movie's line at the cut, and the left edge of the lock at the cut. */
  const CROWN = 'Q -1620 -2750 -1400 -2885 Q -1060 -3075 -680 -3152 L -559 -3176';
  const LOCK = 'Q -731 -2116 -642 -1946 L -611 -1890 L -573 -1829';
  const jaw = 'Q -1150 -324 -592 -67';
  const shoulder = 'Q -820 190 -1000 300';
  const ends = 'Q -1330 430 -1500 560';
  const armhole = 'Q -1110 400 -1130 620 Q -1140 1050 -1060 1510';
  let out = stripLines(s, (cx, nx, cy, ny) => cx < -545 && nx < -545 && CUT.has(`${cy},${ny}`));
  // the dark hair between the jaw and the shoulder, the end of the collar, the vest in the shade of the head, the vest
  out = splice(out, 13, [-595, 155], [-592, -67], `L -612 185 ${shoulder} ${ends} L -1500 430 L -1240 430 L -1240 -100 L -1210 -580 ${jaw}`);
  out = splice(out, 10, [-596, 306], [-595, 155], 'L -612 185 L -595 155');
  out = splice(out, 15, [-605, 1093], [-596, 306], 'Q -880 980 -1000 300 Q -820 190 -612 185 L -596 306');
  out = splice(out, 6, [-610, 1510], [-605, 1093], 'L -1060 1510 Q -1140 1050 -1130 620 Q -1110 400 -1000 300 Q -880 980 -605 1093');
  // The movie's art, mirrored. Her right hand is on her cheek, so the mirror goes without the hand and the arm
  // (contour 1 of the skin, contour 2 of its shade, contour 7 of the white: the sleeve), without the lines around
  // them (contour 31 of the lines is also the edge of the cheek and the jaw), without the small parts below the
  // hair, and without the ink under the fills.
  const HAND: Record<number, readonly number[]> = { 7: [7], 9: [1], 14: [2], 16: [31, 67, 68] };
  const mirror = (path: PathData): PathData => mapPath(path, (x, y) => [2 * AXIS - x, y]);
  const mirrored = s.paths.slice(1).map((p, i): Extra => ({
    after: 0, kind: p.kind, style: p.style,
    path: subpaths(p.path).filter((c, j) => {
      const b = pathBox(c);
      return !HAND[i + 1]?.includes(j) && b.ymin <= 420 && !(b.xmin > 880 && (b.ymax > 450 || b.ymin > 20));
    }).flatMap(mirror),
  }));
  // The hand also hid the lower inner corner of the hair tube. The red of the tube goes on there, and the stripes
  // and the frill of its lower outer corner, turned about the middle of the tube (it leans, so they also shift),
  // with the colours of the lit side in place of the colours of the shaded side. They draw under the mirrored tube.
  const LIT: Record<number, number> = { 13: 4, 8: 5 };
  const corner: Extra[] = [
    { after: 0, kind: 'fill', style: 4, path: mirror(draw('M 895 -600 L 1100 -600 L 1100 -420 L 866 -420 L 895 -600')) },
    ...[7, 10, 15, 16].map((i): Extra => {
      const p = s.paths[i]!;
      const path = subpaths(p.path).filter((c) => {
        const b = pathBox(c);
        return b.xmin >= 1050 && b.xmax <= 1420 && b.ymin >= -540 && b.ymax <= -280;
      }).flatMap((c) => mirror(mapPath(c, (x, y) => [2188 - x, y])));
      return { after: 0, kind: p.kind, style: p.kind === 'fill' ? LIT[p.style] ?? p.style : p.style, path };
    }),
  ];
  return insert(out, [
    // The left arm, as the movie draws her at 31 s: the bare shoulder, then the loose white sleeve with its shade
    // next to the body and a red tie at its top. They draw under the vest, so the vest gives their inner edge.
    { after: 5, kind: 'fill', style: 7, path: 'M -900 300 L -900 1510 L -1500 1510 L -1500 560 Q -1330 430 -1000 300 L -900 300' },
    { after: 5, kind: 'fill', style: 5, path: 'M -900 900 L -1300 860 Q -1400 800 -1500 790 L -1500 1510 L -900 1510 L -900 900' },
    { after: 5, kind: 'fill', style: 10, path: 'M -900 890 L -1235 868 Q -1290 1150 -1230 1510 L -900 1510 L -900 890' },
    { after: 5, kind: 'fill', style: 4, path: 'M -1385 835 L -1295 875 L -1305 905 L -1392 865 L -1385 835' },
    { after: 16, kind: 'line', style: 3, path: 'M -1128 880 L -1300 860 Q -1400 800 -1500 790' },
    { after: 16, kind: 'line', style: 3, path: 'M -1385 835 L -1295 875 L -1305 905 L -1392 865 L -1385 835' },
    { after: 16, kind: 'line', style: 3, path: `M -1000 300 ${armhole}` },
    { after: 16, kind: 'line', style: 3, path: `M -1000 300 ${ends}` },
    // the inner lower corner of the tube with its stripes and the end of its frill, over the dark hair
    { after: 13, kind: 'fill', style: 4, path: 'M -1213 -590 L -1186 -420 L -1228 -412 L -1228 -590 L -1213 -590' },
    { after: 13, kind: 'fill', style: 5, path: 'M -1228 -518 L -1202 -519 L -1200 -505 L -1228 -504 L -1228 -518' },
    { after: 13, kind: 'fill', style: 5, path: 'M -1228 -473 L -1195 -474 L -1193 -460 L -1228 -459 L -1228 -473' },
    { after: 13, kind: 'fill', style: 5, path: 'M -1232 -425 L -1186 -432 L -1140 -372 L -1192 -318 L -1232 -322 L -1232 -425' },
    { after: 16, kind: 'line', style: 3, path: 'M -1232 -420 L -1186 -430 L -1140 -372 L -1192 -318 L -1232 -322' },
    { after: 16, kind: 'line', style: 3, path: 'M -1186 -430 L -1192 -318' },
    // under the mirrored fills: the dark hair behind the face, the cheek in the shade where the hand was
    { after: 0, kind: 'fill', style: 11, path: 'M -1500 -900 L -560 -900 L -560 150 L -1240 300 L -1240 440 L -1500 440 L -1500 -900' },
    { after: 0, kind: 'fill', style: 12, path: `M -1244 -710 L -1210 -580 ${jaw} L -585 -710 L -1244 -710` },
    ...corner,
    ...mirrored,
    // The top of the head and the fringe are her own, not the mirror: the movie's outline of the head and the line of
    // the lock at the cut lead them. Between the lock and the hair at the side hangs one thin strand, as the movie
    // draws her from the front at 41 s, and the forehead shows on both sides of it.
    { after: 0, kind: 'fill', style: 13, path: `M -545 -3900 L -1800 -3900 L -1800 -2610 ${CROWN} L -545 -3178 L -545 -3900` },
    { after: 0, kind: 'fill', style: 7, path: 'M -992 -1970 L -545 -1970 L -545 -1360 L -726 -1360 L -830 -1318 L -992 -1228 L -992 -1970' },
    { after: 0, kind: 'fill', style: 12, path: 'M -992 -1970 L -960 -1970 L -1000 -1235 L -1016 -1235 L -992 -1970' },
    {
      after: 0, kind: 'fill', style: 12,
      path: `M -762 -2302 ${LOCK} L -545 -1829 L -545 -1770 Q -640 -1850 -690 -1800 Q -770 -1560 -985 -1235 L -1010 -1240 Q -800 -1750 -762 -2302`,
    },
    {
      after: 0, kind: 'fill', style: 3,
      path: `M -545 -2420 L -815 -2420 L -935 -2110 L -1002 -1975 L -985 -1955 Q -1000 -1600 -1010 -1240 Q -800 -1750 -762 -2302 ${LOCK} L -545 -1829 L -545 -2420`,
    },
    { after: 0, kind: 'fill', style: 11, path: 'M -987 -1903 Q -1000 -1580 -1010 -1240 Q -873 -1572 -810 -1920 Q -900 -1922 -987 -1903' },
    { after: 0, kind: 'fill', style: 11, path: 'M -545 -1900 L -572 -1900 L -617 -1901 L -573 -1829 L -545 -1829 L -545 -1900' },
    { after: 0, kind: 'line', style: 3, path: 'M -985 -1955 Q -1000 -1600 -1010 -1240 Q -800 -1750 -762 -2302' },
    { after: 0, kind: 'line', style: 3, path: `M -762 -2302 ${LOCK}` },
    { after: 0, kind: 'line', style: 3, path: `M -1800 -2610 ${CROWN}` },
    // the brow shows through the hair, as on the other side
    { after: 0, kind: 'line', style: 3, path: 'M -690 -1488 L -890 -1708 L -970 -1792 L -1113 -1940' },
    { after: 16, kind: 'line', style: 3, path: mirror(draw('M 893 -585 L 866 -420')) },
    { after: 16, kind: 'line', style: 3, path: `M -1288 -975 Q -1273 -842 -1244 -710 L -1210 -580 ${jaw}` },
    { after: 16, kind: 'line', style: 3, path: `M -612 185 ${shoulder}` },
  ]);
}
