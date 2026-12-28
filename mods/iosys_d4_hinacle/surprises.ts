// The hidden surprises of Miracle∞Hinacle. A note at the start of the movie tells to click anything that looks suspicious. The
// scripts of the movie count five of them (`_root.hidden`), and at 194 s the movie sends the spell card "Next episode: Hina
// and the Mysterious Sign" to the game that it is a part of (Mesopotamia 04) when all five are found.
// - The offering box (14 s): each click drops a coin, and a number over the box counts them.
// - The moon (43 s): a UFO comes out from behind it and flies away.
// - The daisy on the chest of Marisa (107 s): it dances and hums.
// - The hills (122 s): Unzan rises behind them, and goes after 3 s.
// - The wreath (158 s): a daisy hums at its click. After the arrow passes, the clicked daisies dance. It counts with a click on
//   each daisy.
// The hit areas are those of the movie. At the moon, at the daisy and at the hills this is an invisible button over the whole
// picture, so there the highlight shows the place of the surprise.
import type { Rect, SwfDoc } from '../../src/format/doc';
import { defineMod, object, text } from '../../src/mod';
import type { Instance } from '../../src/play';
import { fontOf } from '../kit';
import { clip, follow, hitBox, since, type Clicks, type Surprises, type Target } from '../surprise';

/** The shrine: its root depth and character, the depth of the clip with the sign of the box and its character while it takes
 *  clicks, the text with the count, the sound of a coin. */
const SHRINE = { depth: 40, char: 197, box: 13, clip: 166, count: 108, font: 170, coin: 165 };
/** The place of the count in its text field: the middle, the baseline and the em (px). */
const COUNT = { x: 54, y: 14.5, size: 16 };

/** A clip that waits on its first frame for a click on a button in it: the depths of the clip, the character of the clip, the
 *  depth and the character of the button. `mark`: the object of the clip that the highlight goes round, or a box in the twips of
 *  the clip. */
interface Waiting { id: string; path: readonly number[]; root: number; char: number; button: readonly [depth: number, char: number]; mark: number | Rect }
const WAITING: readonly Waiting[] = [
  { id: 'moon', path: [6], root: 393, char: 393, button: [3, 389], mark: 2 },
  // the flower without its stem
  { id: 'daisy', path: [22, 15], root: 708, char: 704, button: [3, 389], mark: { xmin: -600, xmax: 600, ymin: -930, ymax: -130 } },
  // where Unzan (shape 762) comes to rest
  { id: 'hills', path: [3, 3], root: 766, char: 764, button: [1, 761], mark: { xmin: -1584, xmax: 1584, ymin: -1152, ymax: 1153 } },
];

/** The daisies of the wreath: the sprite of one, its clip that waits for the click, and the sprite of a daisy that dances. */
const DAISY = { char: 936, wait: 933, dance: 935, radius: 1091 };
/** The frame of the sprite of a daisy where the clicked ones begin to dance, and the tick that shows it. */
const DANCE = { frame: 363, tick: 5098 };

/** The daisies of the wreath with their keys. */
const daisies = (root: Instance): [string, Instance][] =>
  [...root.children.values()].filter((c) => c.char === DAISY.char).sort((a, b) => a.depth - b.depth).map((c, i) => [`wreath:${i}`, c]);

function targets(doc: SwfDoc, root: Instance): Target[] {
  const out: Target[] = [];
  const shrine = root.children.get(SHRINE.depth), sign = shrine?.char === SHRINE.char ? shrine.children.get(SHRINE.box) : undefined;
  const board = sign?.char === SHRINE.clip ? [...sign.children.values()][0] : undefined;
  const shape = board && doc.characters[board.char];
  if (board && shape?.kind === 'shape') {
    out.push({ key: 'box', surprise: 'box', again: true, sound: SHRINE.coin, hit: { matrix: follow(root, [SHRINE.depth, SHRINE.box, board.depth])!, box: shape.bounds } });
  }
  for (const w of WAITING) {
    if (root.children.get(w.path[0]!)?.char !== w.root) continue;
    const matrix = follow(root, [...w.path, w.button[0]]);
    const at = w.path.reduce<Instance | undefined>((n, d) => n?.children.get(d), root);
    if (!matrix || at?.char !== w.char || at.children.get(w.button[0])?.char !== w.button[1]) continue;
    const thing = typeof w.mark === 'number' ? at.children.get(w.mark) : undefined, ch = thing && doc.characters[thing.char];
    out.push({
      key: w.id, surprise: w.id, hit: { matrix, box: hitBox(doc, w.button[1]) },
      mark: typeof w.mark !== 'number' ? { matrix: follow(root, w.path)!, box: w.mark, oval: true }
        : ch?.kind === 'shape' ? { matrix: follow(root, [...w.path, w.mark])!, box: ch.bounds, oval: true } : undefined,
    });
  }
  const r = DAISY.radius;
  for (const [key, c] of daisies(root)) {
    const wait = c.children.get(1);
    if (wait?.char === DAISY.wait && wait.frame === 0) out.push({ key, surprise: 'wreath', hit: { matrix: follow(root, [c.depth, 1])!, box: { xmin: -r, xmax: r, ymin: -r, ymax: r }, oval: true } });
  }
  return out;
}

const surprises: Surprises = {
  list: [
    { id: 'box', title: 'A coin for Reimu', from: 408, to: 569 },
    { id: 'moon', title: 'The UFO', from: 1303, to: 1436 },
    { id: 'daisy', title: 'The humming daisy', from: 3195, to: 3295 },
    { id: 'hills', title: 'Unzan', from: 3656, to: 3912 },
    { id: 'wreath', title: 'The dancing wreath', from: 4735, to: 5097 },
  ],
  reward: 'All surprises found! In the game, this gives the spell card "Next episode: Hina and the Mysterious Sign".',
  targets,
  mod: (clicks: Clicks) => defineMod({
    id: 'surprises',
    title: 'Surprises',
    movie: 'iosys_d4_hinacle',
    load: (define, doc) => {
      const font = fontOf(doc, SHRINE.font, 'hinacle surprises');
      const digits = Array.from({ length: 10 }, (_, n) => define(text(String(n), font, 0, 0, { size: COUNT.size, color: [255, 255, 255, 255] })).id);
      const advance = (font.advances![font.codes.indexOf(0x30)]! * COUNT.size * 20) / font.em;
      const open = WAITING.map((w) => ({ ...w, play: clip(doc, w.char, 1) }));
      const hum = clip(doc, DAISY.wait, 1), dance = clip(doc, DAISY.dance);
      return (tick, f) => {
        if (!clicks.size) return;
        const shrine = f.root.children.get(SHRINE.depth), count = shrine?.char === SHRINE.char ? shrine.children.get(SHRINE.count) : undefined;
        const coins = count ? (clicks.get('box') ?? []).filter((t) => t <= tick).length : 0;
        if (count && coins) {
          const str = String(coins), x0 = COUNT.x * 20 - (str.length * advance) / 2, m = count.matrix;
          f.remove({ path: [SHRINE.depth, SHRINE.count] });
          [...str].forEach((d, i) => f.add(object({
            char: digits[Number(d)]!, depth: SHRINE.count + i / 100, matrix: { ...m, tx: Math.round(m.tx + x0 + i * advance), ty: m.ty + COUNT.y * 20 },
          }), [SHRINE.depth]));
        }
        for (const w of open) {
          const k = since(clicks, w.id, tick);
          if (k < 0 || f.root.children.get(w.path[0]!)?.char !== w.root) continue;
          f.edit({ path: w.path, char: w.char }, (c) => { c.children = new Map(w.play(k)); });
        }
        for (const [key, c] of daisies(f.root)) {
          const at = clicks.get(key)?.[0];
          if (at === undefined || at > tick) continue;
          f.edit({ path: [c.depth, 1] }, (o) => {
            if (c.frame < DANCE.frame) {
              o.frame = tick - at + 1;
              o.children = new Map(hum(tick - at));
            } else {
              o.char = DAISY.dance;
              o.children = new Map(dance(tick - DANCE.tick));
            }
          });
        }
      };
    },
  }),
};

export default surprises;
