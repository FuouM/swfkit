// Cirno's Perfect Math Class in 16:9. The movie draws its picture between a top bar ("Lyric on") and a lower bar with
// the lyric line: the picture is 480 x 313 px (y 23..336). The mod removes the bars and shows a 16:9 box of the
// height of the picture: the whole picture and 38 px more on each side. The lyric line moves up into the bottom of
// the picture with its outline. In the shots with the band of "◎バカ" at the bottom it sits just above the band.
// Where a caption of the picture is at the bottom, the caption moves up a little.
// Most backgrounds end some px outside the stage: on each tick the mod stretches the background (the lowest large
// shape of the root, and the layers of its size over it) just enough to fill the 16:9 box, so the art goes on without
// a seam. The plaid of the bus shots repeats at its own period instead, and sides.ts completes the forest behind Suwako
// and the wall with the octagonal window. Flashes and fades (one solid fill as wide as the stage) grow to the 16:9 box.
// The band of "◎バカ" scrolls to the left and starts at the left edge of the stage on some ticks: a copy of the band one
// band width to the left fills the strip. Objects that the movie drops or first shows at the edge of its stage go on to
// the edge of the 16:9 box (sides.ts).
import type { Matrix, Rect, Shape } from '../../src/format/doc';
import { box, mul } from '../../src/geom';
import { defineMod, type Box } from '../../src/mod';
import type { Instance } from '../../src/play';
import { pathBox } from '../kit';
import { blankLoader, inChorus, LYRIC, LYRIC_ON, smoothStrips, SWITCH } from './fit';
import { sides } from './sides';

/** The 16:9 box around the picture (twips): the height of the picture (y 23..336 px), 38 px more on each side. */
const WIDE: Box = { x: -764, y: 460, width: 11128, height: 6260 };
/** The box that a background must fill: the 16:9 box and 2 px more on each side (twips). */
const FILL: Rect = { xmin: WIDE.x - 40, xmax: WIDE.x + WIDE.width + 40, ymin: WIDE.y - 40, ymax: WIDE.y + WIDE.height + 40 };
/** A shape that spans less than this part of the 16:9 box is a part of the background: it does not stretch. */
const MOST = 0.8;
/** The bars and the cover of the area around the stage (root depths). */
const BARS = 240, COVER = 242;
/** The move of the lyric line from the lower bar into the bottom of the picture, and above the band (twips). */
const LIFT = -460, OVER_BAND = -1180;
/** The two bands of "◎バカ" in each chorus (root depths) and their width: 8 times the period of the pattern (twips, in
 *  the space of the shape). By depth: the `english` mod puts its own shapes in their place, at and just over it. */
const BANDS: ReadonlySet<number> = new Set([110, 118, 231, 239]), BAND_WIDTH = 8 * 2199;
/** The plaid of the bus shots (shape id) and the period of its pattern (twips, in the space of the shape). */
const PLAID = 525, PLAID_PERIOD = 3291;
/** Backgrounds that already fill the box, or that sides.ts completes (shape ids): the garden, whose lower part is
 *  behind the floor, the wall with the octagonal window, and the forest behind Suwako in colour and in grey. */
const WHOLE: ReadonlySet<number> = new Set([728, 639, 873, 926]);
/** The turned blue rays of the chorus (shape id) and the least growth that fills the box on every tick: the rays shake,
 *  and a growth of its own on each tick would make them pump. */
const RAYS = 242, RAYS_GROWTH = 1.082;
/** A shape at least this wide (twips) can be the background or a flash. */
const BACKGROUND = 8000;
/** A layer with a box this near to that of the background (twips, at each edge) is a part of the background. */
const SAME = 40;
/** A flash covers the picture: from at most this x, y to at least the stage less them (twips). */
const EDGE = 600;
/** 1.5 times about the middle of the stage. */
const GROW: Matrix = { a: 1.5, b: 0, c: 0, d: 1.5, tx: -2400, ty: -1800 };

/** Captions at the bottom of the picture that move up over the lyric line: the ticks, the root depths of their
 *  objects (with the labels that the `english` mod adds just over them) and the move (twips). With `scale` they also
 *  shrink about the middle of the stage at the height `top` (twips). */
const CAPTIONS: readonly { from: number; to: number; depths: readonly number[]; dy: number; scale?: number; top?: number }[] = [
  // "LAST STAGE BOSS"
  { from: 493, to: 571, depths: [17], dy: -440 },
  // "天才" and "秀才" ("Genius" and "Prodigy")
  { from: 573, to: 616, depths: [35, 36], dy: -140 },
  // "有頂天" ("Cloud Nine")
  { from: 617, to: 659, depths: [27], dy: -200 },
  // the answer box of the bus problem: the box, its letter and "0 people"
  { from: 1825, to: 1885, depths: [15, 16], dy: -260 },
  // "決着 / KNOCK OUT"
  { from: 2946, to: 2959, depths: [43, 44, 45], dy: -60, scale: 0.93, top: 500 },
];

/** A large shape of the root: its object, its bounds and the box where its art is whole (twips, in the space of the
 *  root). */
interface Layer { c: Instance; bounds: Rect; whole: Rect }

/** A move by `dx`, `dy` twips. */
const shift = (dx: number, dy: number): Matrix => ({ a: 1, b: 0, c: 0, d: 1, tx: dx, ty: dy });

/** The box where the art of shape `s` is whole (twips). Its bounds can be larger: they have the lines, and some art
 *  ends before them (a forest whose trees and bushes stop where only the sky goes on). Across: the part that all the
 *  fills as wide as the art have. Down: all the fills. */
function wholeBox(s: Shape): Rect {
  const boxes = s.paths.filter((p) => p.kind === 'fill').map((p) => pathBox(p.path));
  const wide = Math.max(...boxes.map((b) => b.xmax - b.xmin)) * 0.9;
  const r = { xmin: -Infinity, ymin: Infinity, xmax: Infinity, ymax: -Infinity };
  for (const b of boxes) {
    if (b.xmax - b.xmin >= wide) { r.xmin = Math.max(r.xmin, b.xmin); r.xmax = Math.min(r.xmax, b.xmax); }
    r.ymin = Math.min(r.ymin, b.ymin); r.ymax = Math.max(r.ymax, b.ymax);
  }
  return r;
}

/** The scale `k` and shift `t` (x' = k x + t) that take the span `lo`..`hi` over `min`..`max`: each end moves only as
 *  far as it must. None when the span is already over it, or when it is too short to be all of the background. */
function span(lo: number, hi: number, min: number, max: number): { k: number; t: number } | undefined {
  const l = Math.min(lo, min), h = Math.max(hi, max);
  if ((l === lo && h === hi) || hi - lo < MOST * (max - min)) return undefined;
  const k = (h - l) / (hi - lo);
  return { k, t: l - k * lo };
}

export default defineMod({
  id: 'wide',
  title: '16:9',
  movie: 'iosys_toho9_sansuukyoushitsu',
  stage: WIDE,
  load: (define, doc) => {
    const wholes = new Map<number, Rect>();
    const loader = blankLoader(define);
    const more = sides(define, doc);
    return (tick, f) => {
      loader(tick, f);
      smoothStrips(tick, f);
      // without the lyric line (the `clean` mod) the captions stay where the movie has them
      const lyrics = f.at(LYRIC_ON) !== undefined;
      f.remove({ path: [BARS] });
      f.remove({ path: [COVER] });
      f.remove({ path: [SWITCH] });
      let bg: Layer | undefined;
      const layers: Layer[] = [];
      const flashes: number[] = [];
      const bands: Instance[] = [];
      for (const c of f.root.children.values()) {
        if (inChorus(tick) && BANDS.has(Math.floor(c.depth))) { bands.push(c); continue; }
        const ch = doc.characters[c.char];
        if (ch?.kind !== 'shape' || !c.visible || c.clip !== undefined) continue;
        const b = box(c.matrix, ch.bounds);
        if (b.xmax - b.xmin < BACKGROUND || b.xmax < 0 || b.xmin > 9600 || b.ymax < 0 || b.ymin > 7200) continue;
        let w = wholes.get(c.char);
        if (!w) { w = wholeBox(ch); wholes.set(c.char, w); }
        const l: Layer = { c, bounds: b, whole: box(c.matrix, w) };
        if (!bg || c.depth < bg.c.depth) bg = l;
        if (ch.fills.length === 1 && ch.fills[0]!.type === 'solid' && b.xmin <= EDGE && b.ymin <= EDGE && b.xmax >= 9600 - EDGE && b.ymax >= 7200 - EDGE) flashes.push(c.depth);
        else layers.push(l);
      }
      const lift = bands.length ? OVER_BAND : LIFT;
      f.edit({ path: [LYRIC] }, (c) => { c.matrix = { ...c.matrix, ty: c.matrix.ty + lift }; });
      for (const s of CAPTIONS) {
        if (!lyrics || tick < s.from || tick > s.to) continue;
        const k = s.scale ?? 1;
        const place: Matrix = { a: k, b: 0, c: 0, d: k, tx: 4800 * (1 - k), ty: (s.top ?? 0) * (1 - k) + s.dy };
        for (const d of [...f.root.children.keys()]) {
          if (s.depths.includes(Math.floor(d))) f.edit({ path: [d] }, (c) => { c.matrix = mul(place, c.matrix); });
        }
      }
      // the band one band width to its left: it fills the left strip when the band starts at the edge of the stage
      for (const c of bands) {
        f.add({ ...c, depth: c.depth - 0.25, matrix: mul(c.matrix, shift(-BAND_WIDTH, 0)), key: `${c.key}:wide`, cache: undefined, dirty: undefined }, []);
      }
      for (const d of flashes) if (d !== bg?.c.depth) f.edit({ path: [d] }, (c) => { c.matrix = mul(GROW, c.matrix); });
      more(tick, f);
      if (!bg || WHOLE.has(bg.c.char)) return;
      const base = bg.c;
      if (base.char === PLAID) {
        // copies of the plaid a whole number of periods to each side, under it
        const b = bg.whole;
        const step = box(base.matrix, { xmin: 0, xmax: PLAID_PERIOD, ymin: 0, ymax: 0 });
        const p = step.xmax - step.xmin;
        const left = Math.ceil((b.xmin - FILL.xmin) / p), right = Math.ceil((FILL.xmax - b.xmax) / p);
        if (left > 0) f.add({ ...base, depth: base.depth - 0.2, matrix: mul(base.matrix, shift(-left * PLAID_PERIOD, 0)), key: `${base.key}:wide1`, cache: undefined, dirty: undefined }, []);
        if (right > 0) f.add({ ...base, depth: base.depth - 0.1, matrix: mul(base.matrix, shift(right * PLAID_PERIOD, 0)), key: `${base.key}:wide2`, cache: undefined, dirty: undefined }, []);
        return;
      }
      // a turned background (the blue rays of the chorus, that also shake): its box on the root reaches the corners,
      // but the turned art does not. It grows evenly about its centre until the corners of the box are in its art
      const m = base.matrix;
      if (m.b !== 0 || m.c !== 0) {
        const w = wholes.get(base.char)!, cx = (w.xmin + w.xmax) / 2, cy = (w.ymin + w.ymax) / 2;
        const det = m.a * m.d - m.b * m.c;
        let k = base.char === RAYS ? RAYS_GROWTH : 1;
        for (const [X, Y] of [[FILL.xmin, FILL.ymin], [FILL.xmax, FILL.ymin], [FILL.xmin, FILL.ymax], [FILL.xmax, FILL.ymax]] as const) {
          const x = ((X - m.tx) * m.d - (Y - m.ty) * m.c) / det, y = ((Y - m.ty) * m.a - (X - m.tx) * m.b) / det;
          k = Math.max(k, Math.abs(x - cx) / ((w.xmax - w.xmin) / 2), Math.abs(y - cy) / ((w.ymax - w.ymin) / 2));
        }
        if (k > 1) f.edit({ path: [base.depth] }, (c) => { c.matrix = mul(c.matrix, { a: k, b: 0, c: 0, d: k, tx: cx * (1 - k), ty: cy * (1 - k) }); });
        return;
      }
      // the background and the layers of its size over it (a second background that fades in) stretch together, so
      // that the art of all of them fills the box
      const at = bg.bounds;
      const group = [bg, ...layers.filter(({ bounds: o }) => o !== at && Math.max(
        Math.abs(o.xmin - at.xmin), Math.abs(o.xmax - at.xmax), Math.abs(o.ymin - at.ymin), Math.abs(o.ymax - at.ymax),
      ) <= SAME)];
      const r = group.reduce((a, l) => ({
        xmin: Math.max(a.xmin, l.whole.xmin), xmax: Math.min(a.xmax, l.whole.xmax),
        ymin: Math.max(a.ymin, l.whole.ymin), ymax: Math.min(a.ymax, l.whole.ymax),
      }), bg.whole);
      const sx = span(r.xmin, r.xmax, FILL.xmin, FILL.xmax);
      const sy = span(r.ymin, r.ymax, FILL.ymin, FILL.ymax);
      if (!sx && !sy) return;
      const fit: Matrix = { a: sx?.k ?? 1, b: 0, c: 0, d: sy?.k ?? 1, tx: sx?.t ?? 0, ty: sy?.t ?? 0 };
      for (const l of group) f.edit({ path: [l.c.depth] }, (c) => { c.matrix = mul(fit, c.matrix); });
    };
  },
});
