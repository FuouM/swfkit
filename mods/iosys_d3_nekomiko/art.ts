// Vector art extensions at the 16:9 side edges for iosys_d3_nekomiko/wide.ts.
// Each helper appends solid-colour / gradient contours (twips) to the movie's own shapes so art continues naturally
// past the 4:3 stage edges without stretching or flat warp bands.
import type { DrawPath, LineStyle, PathData, Rect, Rgba, Shape } from '../../src/format/doc';
import { union } from '../../src/geom';
import { circle, mapPath, pathBox, rect, subpaths } from '../kit';

/** A contour or a part of one from text: `M x y`, `L x y`, `Q cx cy x y` (twips of the shape). */
function draw(text: string): number[] {
  const out: number[] = [];
  for (const [, op, nums] of text.matchAll(/([MLQ])([^MLQ]*)/g)) out.push('MLQ'.indexOf(op!), ...nums!.trim().split(/\s+/).map(Number));
  return out;
}

/** Shape `s` with the straight edge from `a` to `b` of path `index` replaced by `chain` (text without a move, it must
 *  end at `b`). The movie cut its art with such an edge at the side of the stage: the chain continues the art. */
function splice(s: Shape, index: number, a: readonly [number, number], b: readonly [number, number], chain: string): Shape {
  const p = s.paths[index]!;
  const ops = draw(chain);
  if (ops.at(-2) !== b[0] || ops.at(-1) !== b[1]) throw new Error(`the chain of path ${index} does not end at ${b.join(',')}`);
  const out: number[] = [];
  let x = 0, y = 0, done = false;
  for (let k = 0; k < p.path.length;) {
    const n = p.path[k] === 2 ? 5 : 3;
    const nx = p.path[k + n - 2]!, ny = p.path[k + n - 1]!;
    if (!done && p.path[k] === 1 && x === a[0] && y === a[1] && nx === b[0] && ny === b[1]) {
      out.push(...ops);
      done = true;
    } else out.push(...p.path.slice(k, k + n));
    x = nx; y = ny; k += n;
  }
  if (!done) throw new Error(`path ${index} has no edge from ${a.join(',')} to ${b.join(',')}`);
  return { ...s, paths: s.paths.map((q, i) => (i === index ? { ...q, path: out } : q)) };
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

function poly(pts: readonly (readonly [number, number])[]): PathData {
  const [x0, y0] = pts[0]!;
  return [0, x0, y0, ...pts.slice(1).flatMap(([x, y]) => [1, x, y]), 1, x0, y0];
}

function append(
  s: Shape,
  extraFills: readonly Rgba[],
  extraPaths: readonly { style: number; path: PathData }[],
  extraLineStyles: readonly LineStyle[] = [],
  extraLinePaths: readonly { style: number; path: PathData }[] = [],
): Shape {
  const base = s.fills.length;
  const lineBase = s.lines.length;
  const fills = [...s.fills, ...extraFills.map((color) => ({ type: 'solid' as const, color }))];
  const lines = [...s.lines, ...extraLineStyles];
  const paths: DrawPath[] = [
    ...s.paths,
    ...extraPaths.map((p) => ({ kind: 'fill' as const, style: p.style < 0 ? ~p.style : base + p.style, path: p.path })),
    ...extraLinePaths.map((p) => ({ kind: 'line' as const, style: lineBase + p.style, path: p.path })),
  ];
  const bounds = paths.reduce<Rect>((b, p) => union(b, pathBox(p.path)) ?? b, s.bounds);
  return { ...s, fills, lines, paths, bounds };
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

/** 2. Shrine wide shot (ticks 719..861 & 916..1013, shape 187): continue mountain and rounded bushes to the right. */
export function extendShrineBushes(s: Shape): Shape {
  const LINE: Rgba = [56, 64, 53, 255];
  const LIGHT: Rgba = [168, 179, 149, 255];
  const MID: Rgba = [100, 112, 80, 255];
  const DARK: Rgba = [73, 82, 58, 255];
  const b1 = circle(4850, 950, 1150);
  const b2 = circle(6100, 1250, 1050);
  const b3 = circle(5450, 1550, 920);
  const b4 = circle(6750, 1500, 980);
  // Strip vertical cut-edge line segments on right (x >= 6600) of p11 so no stray vertical line shows below the hat
  const cleaned: Shape = {
    ...s,
    paths: s.paths.map((p) => (p.kind !== 'line' ? p : {
      ...p,
      path: (() => {
        const out: number[] = [];
        for (let k = 0; k < p.path.length;) {
          const op = p.path[k]!, n = op === 2 ? 2 : 1;
          const x = p.path[k + 1 + (n - 1) * 2]!;
          if (op === 0 || x < 6600) out.push(...p.path.slice(k, k + 1 + n * 2));
          k += 1 + n * 2;
        }
        return out;
      })(),
    })),
  };
  return append(
    cleaned,
    [LINE, LIGHT, MID, DARK],
    [
      // Distant mountain slope continuing right
      { style: 0, path: poly([[4300, -1850], [7200, -1100], [7200, 2406], [4300, 2406]]) },
      { style: 2, path: poly([[4300, -1790], [7200, -1040], [7200, 2406], [4300, 2406]]) },
      // Rounded bush silhouettes (outline then fills)
      { style: 0, path: circle(4850, 950, 1210) },
      { style: 0, path: circle(6100, 1250, 1110) },
      { style: 1, path: b1 },
      { style: 2, path: b2 },
      { style: 0, path: circle(5450, 1550, 980) },
      { style: 0, path: circle(6750, 1500, 1040) },
      { style: 2, path: b3 },
      { style: 3, path: b4 },
      // Ground clip bar at bottom of bushes so they sit cleanly on the shrine courtyard
      { style: 0, path: rect({ xmin: 4300, ymin: 1750, xmax: 7300, ymax: 2406 }) },
      { style: 3, path: rect({ xmin: 4300, ymin: 1800, xmax: 7300, ymax: 2406 }) },
    ],
  );
}

/** 3. Shrine close-up of Reimu (ticks 862..915): sky, hills & bushes behind the shrine roof. */
export function closeupSkyBg(): Shape {
  const SKY_TOP: Rgba = [156, 198, 232, 255];
  const SKY_BOT: Rgba = [220, 235, 247, 255];
  const HILL: Rgba = [100, 112, 80, 255];
  const BUSH: Rgba = [73, 82, 58, 255];
  return {
    kind: 'shape',
    id: 0,
    bounds: { xmin: -2400, xmax: 12000, ymin: -1000, ymax: 5000 },
    fills: [
      {
        type: 'linear',
        spread: 'pad',
        linearRgb: false,
        matrix: { a: 0, b: 0.18, c: -0.18, d: 0, tx: 4800, ty: 1400 },
        stops: [{ ratio: 0, color: SKY_TOP }, { ratio: 255, color: SKY_BOT }],
      },
      { type: 'solid', color: HILL },
      { type: 'solid', color: BUSH },
    ],
    lines: [],
    paths: [
      { kind: 'fill', style: 0, path: rect({ xmin: -2400, ymin: -1000, xmax: 12000, ymax: 4800 }) },
      { kind: 'fill', style: 1, path: poly([[-2400, 2400], [1800, 1600], [7200, 1500], [12000, 2300], [12000, 5000], [-2400, 5000]]) },
      { kind: 'fill', style: 2, path: circle(-1100, 3200, 1100) },
      { kind: 'fill', style: 2, path: circle(10800, 3150, 1200) },
    ],
  };
}

/** 4a. Veranda room (ticks 1442..1500, shape 307): continue wall, veranda planks & shadow left, shoji wall right. */
export function extendVerandaRoom(s: Shape): Shape {
  const WALL: Rgba = [228, 223, 203, 255];
  const WOOD_LT: Rgba = [181, 146, 117, 255];
  const WOOD_DK: Rgba = [141, 102, 78, 255];
  const UNDER: Rgba = [57, 37, 34, 255];
  const PILLAR: Rgba = [159, 116, 87, 255];
  // Strip vertical cut-edge line segments on right (x >= 6600) of p11 so no stray vertical line shows below the hat
  const cleaned: Shape = {
    ...s,
    paths: s.paths.map((p) => (p.kind !== 'line' ? p : {
      ...p,
      path: (() => {
        const out: number[] = [];
        for (let k = 0; k < p.path.length;) {
          const op = p.path[k]!, n = op === 2 ? 2 : 1;
          const x = p.path[k + 1 + (n - 1) * 2]!;
          if (op === 0 || x < 6600) out.push(...p.path.slice(k, k + 1 + n * 2));
          k += 1 + n * 2;
        }
        return out;
      })(),
    })),
  };
  return append(
    cleaned,
    [WALL, WOOD_LT, WOOD_DK, UNDER, PILLAR],
    [
      // Left room wall & veranda floor
      { style: 0, path: rect({ xmin: -6800, ymin: -6500, xmax: -4850, ymax: 820 }) },
      { style: 1, path: rect({ xmin: -6800, ymin: 820, xmax: -4850, ymax: 2250 }) },
      { style: 2, path: rect({ xmin: -6800, ymin: 2250, xmax: -4850, ymax: 2560 }) },
      { style: 3, path: rect({ xmin: -6800, ymin: 2560, xmax: -4850, ymax: 4450 }) },
      // Right wall & veranda floor
      { style: 4, path: rect({ xmin: 5580, ymin: -6500, xmax: 7200, ymax: 820 }) },
      { style: 1, path: rect({ xmin: 5580, ymin: 820, xmax: 7200, ymax: 2250 }) },
      { style: 2, path: rect({ xmin: 5580, ymin: 2250, xmax: 7200, ymax: 2560 }) },
      { style: 3, path: rect({ xmin: 5580, ymin: 2560, xmax: 7200, ymax: 4450 }) },
    ],
  );
}

/** 4b. Veranda thought bubble (ticks 1442..1500, shape 308): continue upper-right puff cleanly. */
export function extendVerandaBubble(s: Shape): Shape {
  const WHITE: Rgba = [255, 255, 255, 255];
  const LINE: Rgba = [112, 78, 79, 255];
  // Strip vertical cut-edge line segments on right (x >= 6600) of p11 so no stray vertical line shows below the hat
  const cleaned: Shape = {
    ...s,
    paths: s.paths.map((p) => (p.kind !== 'line' ? p : {
      ...p,
      path: (() => {
        const out: number[] = [];
        for (let k = 0; k < p.path.length;) {
          const op = p.path[k]!, n = op === 2 ? 2 : 1;
          const x = p.path[k + 1 + (n - 1) * 2]!;
          if (op === 0 || x < 6600) out.push(...p.path.slice(k, k + 1 + n * 2));
          k += 1 + n * 2;
        }
        return out;
      })(),
    })),
  };
  return append(
    cleaned,
    [LINE, WHITE],
    [
      { style: 0, path: circle(5650, -3950, 1280) },
      { style: 1, path: circle(5650, -3950, 1220) },
    ],
  );
}

/** 4c. Veranda light overlay (ticks 1442..1500, shape 316): extend left edge cleanly. */
export function extendVerandaLight(s: Shape): Shape {
  return append(s, [[255, 255, 255, 110]], [{ style: 0, path: rect({ xmin: -6800, ymin: -6000, xmax: -4600, ymax: 3400 }) }]);
}

/** 5a. Sea waves (ticks 1520..1600, shape 321): rhythmic sinusoidal wave crest and sea body on both sides. */
export function extendSeaWaves(s: Shape): Shape {
  const WHITE: Rgba = [255, 255, 255, 255];
  const SEA: Rgba = [131, 169, 194, 255];
  const waveBand = (xStart: number, xEnd: number, yBase: number, amp: number, period: number, phase: number, yBottom: number) => {
    const pts: [number, number][] = [];
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const x = xStart + ((xEnd - xStart) * i) / steps;
      const y = yBase + Math.sin((x / period) * Math.PI * 2 + phase) * amp;
      pts.push([Math.round(x), Math.round(y)]);
    }
    return {
      crest: poly([...pts, ...pts.slice().reverse().map(([x, y]): [number, number] => [x, y + 360])]),
      body: poly([...pts.map(([x, y]): [number, number] => [x, y + 320]), [xEnd, yBottom], [xStart, yBottom]]),
    };
  };
  const left = waveBand(-8800, -5820, -8120, 260, 2800, 0, -3794);
  const right = waveBand(5820, 8800, -7860, 240, 2800, 2.2, -3794);
  // Strip vertical cut-edge line segments on right (x >= 6600) of p11 so no stray vertical line shows below the hat
  const cleaned: Shape = {
    ...s,
    paths: s.paths.map((p) => (p.kind !== 'line' ? p : {
      ...p,
      path: (() => {
        const out: number[] = [];
        for (let k = 0; k < p.path.length;) {
          const op = p.path[k]!, n = op === 2 ? 2 : 1;
          const x = p.path[k + 1 + (n - 1) * 2]!;
          if (op === 0 || x < 6600) out.push(...p.path.slice(k, k + 1 + n * 2));
          k += 1 + n * 2;
        }
        return out;
      })(),
    })),
  };
  return append(
    cleaned,
    [WHITE, SEA],
    [
      { style: 1, path: left.body },
      { style: 1, path: right.body },
      { style: 0, path: left.crest },
      { style: 0, path: right.crest },
    ],
  );
}

/** 5b. Sea clouds (ticks 1520..1600, shape 328): puffy clouds at both sides. */
export function extendSeaClouds(s: Shape): Shape {
  const WHITE: Rgba = [255, 255, 255, 255];
  const SHADE: Rgba = [199, 211, 210, 255];
  // Strip vertical cut-edge line segments on right (x >= 6600) of p11 so no stray vertical line shows below the hat
  const cleaned: Shape = {
    ...s,
    paths: s.paths.map((p) => (p.kind !== 'line' ? p : {
      ...p,
      path: (() => {
        const out: number[] = [];
        for (let k = 0; k < p.path.length;) {
          const op = p.path[k]!, n = op === 2 ? 2 : 1;
          const x = p.path[k + 1 + (n - 1) * 2]!;
          if (op === 0 || x < 6600) out.push(...p.path.slice(k, k + 1 + n * 2));
          k += 1 + n * 2;
        }
        return out;
      })(),
    })),
  };
  return append(
    cleaned,
    [WHITE, SHADE],
    [
      { style: 0, path: circle(-5800, 1200, 1100) },
      { style: 0, path: circle(-4900, 1500, 950) },
      { style: 1, path: circle(-5600, 1550, 880) },
      { style: 0, path: circle(7100, 1300, 1250) },
      { style: 0, path: circle(8100, 1550, 1050) },
      { style: 1, path: circle(7400, 1620, 940) },
    ],
  );
}

/** 6. Okuu comic panel (ticks 1640..1700, shape 329): extend sky, pink ray and clean black border at top-right. */
export function extendOkuuPanel(s: Shape): Shape {
  const SKY: Rgba = [222, 236, 237, 255];
  const RAY: Rgba = [225, 136, 137, 255];
  const BORDER: Rgba = [18, 6, 6, 255];
  // Strip vertical cut-edge line segments on right (x >= 6600) of p11 so no stray vertical line shows below the hat
  const cleaned: Shape = {
    ...s,
    paths: s.paths.map((p) => (p.kind !== 'line' ? p : {
      ...p,
      path: (() => {
        const out: number[] = [];
        for (let k = 0; k < p.path.length;) {
          const op = p.path[k]!, n = op === 2 ? 2 : 1;
          const x = p.path[k + 1 + (n - 1) * 2]!;
          if (op === 0 || x < 6600) out.push(...p.path.slice(k, k + 1 + n * 2));
          k += 1 + n * 2;
        }
        return out;
      })(),
    })),
  };
  return append(
    cleaned,
    [SKY, RAY, BORDER],
    [
      { style: 0, path: poly([[2800, -4550], [4350, -4550], [4350, -2900], [2800, -2900]]) },
      { style: 1, path: poly([[2600, -4300], [4350, -4550], [4350, -4050], [2600, -3900]]) },
      { style: 2, path: poly([[2600, -4560], [4360, -4560], [4360, -4380], [2600, -4380]]) },
      { style: 2, path: poly([[4180, -4560], [4360, -4560], [4360, 2911], [4180, 2911]]) },
    ],
  );
}

/** 7. Reimu and the dango (ticks 3147..3237, shape 555). The movie cut her art at about x = -572, right of her left
 *  eye. The left of her head is the right of her head: the movie's art, mirrored about the middle of the face, draws
 *  under the movie's fills. Her right hand is on her cheek, so the mirrored art goes without the hand, and the cheek,
 *  the jaw, the hair behind them, the shoulder and the vest are drawn here. */
export function extendDangoReimu(s: Shape): Shape {
  /** The x of the middle of the face: between the eyes, through the blush and the tie. */
  const AXIS = -160;
  /** The ink lines along the cut, each as the y of its two ends. */
  const CUT = new Set(['-1829,-67', '-3176,-3797', '-1900,-3176', '1093,1510', '1093,306', '-67,155', '-1900,-1829', '-77,-67', '-73,-77']);
  // the edge of the face from the mirrored cheek to the jaw at the cut, the top of the vest, the top of the bare
  // shoulder (the hair lies on both), the outer edge of the vest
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
    // under the mirrored fills: the dark hair behind the face, the cheek in the shade where the hand was
    { after: 0, kind: 'fill', style: 11, path: 'M -1500 -900 L -560 -900 L -560 150 L -1240 300 L -1240 440 L -1500 440 L -1500 -900' },
    { after: 0, kind: 'fill', style: 12, path: `M -1244 -710 L -1210 -580 ${jaw} L -585 -710 L -1244 -710` },
    ...corner,
    ...mirrored,
    { after: 16, kind: 'line', style: 3, path: mirror(draw('M 893 -585 L 866 -420')) },
    { after: 16, kind: 'line', style: 3, path: `M -1288 -975 Q -1273 -842 -1244 -710 L -1210 -580 ${jaw}` },
    { after: 16, kind: 'line', style: 3, path: `M -612 185 ${shoulder}` },
    // the lock of the fringe at the cut comes from the upper left, and the mirrored fringe ends at the cut with a
    // straight edge: a wedge of skin parts the two, up to the edge of the hair above
    { after: 9, kind: 'fill', style: 7, path: 'M -545 -1829 L -573 -1829 L -620 -1900 Q -690 -1650 -740 -1350 L -545 -1350 L -545 -1829' },
    { after: 16, kind: 'line', style: 3, path: 'M -573 -1829 L -620 -1900 Q -690 -1650 -740 -1350' },
  ]);
}
