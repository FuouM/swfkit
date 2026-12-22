// Cirno's Perfect Math Class in English. The movie draws every text as a shape: the lyric line, the chalk board, the
// title, the game over screen, the end card. A text that is a shape of its own becomes an English text in its place
// (the object keeps its place, motion, colour transform and filters). Where Japanese glyphs share a shape with other
// art, the mod removes the contours of the glyphs (`cut`) and adds the English text over the shape with its motion.
// English labels get the outlines of the Japanese glyphs as glows. The translations are by the author of this mod.
import type { Filter, PathData, Rgba } from '../../src/format/doc';
import { defineMod, object } from '../../src/mod';
import type { Instance } from '../../src/play';
import { HAND } from '../fonts/hand';
import { HEAVY } from '../fonts/heavy';
import { MARKER } from '../fonts/marker';
import { MINCHO } from '../fonts/mincho';
import { POP } from '../fonts/pop';
import { ROUND } from '../fonts/round';
import { blankLoader, label, outlines, smoothStrips, strip, type Area, type Cut, type Label, type Look } from './fit';
import { circle, shapeOf } from '../kit';

/** The English of one character. `cut`: the glyphs to remove; without it the whole shape goes. `backdrop`: solid-colour
 *  paths (twips) added behind labels in place of stripped background art. */
interface Part {
  cut?: Cut[];
  backdrop?: readonly { paths: readonly PathData[]; color: Rgba }[];
  labels: Label[];
}

const WHITE: Rgba = [255, 255, 255, 255], BLACK: Rgba = [0, 0, 0, 255], BLUE: Rgba = [70, 108, 146, 255];
const RED: Rgba = [221, 48, 27, 255], PINK: Rgba = [237, 136, 135, 255], GREY: Rgba = [62, 65, 62, 255];

/** The lyric line under the picture (root depth 241): blue glyphs with a white outline and a thin blue rim, up to 460 px
 *  wide. The edges do not shrink with the line, so the spaces are wide and the long lines short. */
const LYRIC_LOOK: Look = {
  font: POP, wordSpace: 0.5, face: { stops: [[0, [98, 150, 205, 255]], [1, [44, 82, 138, 255]]] },
  edges: [{ px: 3.6, paint: [52, 84, 128, 255], dy: 0.6 }, { px: 2.8, paint: WHITE }],
};
const lyric = (en: string): Part => ({ labels: [{ en, w: 460, size: 18, color: BLUE, look: LYRIC_LOOK }] });
const STUPID3 = lyric('Stu~pid, stu~pid   Stu~pid, stu~pid   Stu~pid, stu~pid');
const STUPID2 = lyric('Stu~pid, stu~pid   Stu~pid, stu~pid');
const STUPID1 = lyric('Stu~pid, stu~pid!');

/** Helper for a bottle label: keeps the original white label contour & olive-grey shading, cuts only the red kanji and
 *  small white glyph holes, and places PEERLESS MAX inside `area` at `turn` degrees. */
const bottleLabel = (area: Area, turn: number, size = 7.5, lead = 9): { cut: Cut[]; label: Label } => ({
  cut: [{ area, colors: [0xa03629] }, { area, colors: [0xffffff], maxW: 200 }],
  label: { en: 'PEERLESS\nMAX', area, size, color: [160, 54, 41, 255], look: { font: MINCHO, turn, lead } },
});
const BOTTLE_MAIN = bottleLabel([255, 495, 755, 1195], 54, 7.5, 9);
const BOTTLE_LEFT = bottleLabel([-4340, -25, -3650, 495], -37, 6.5, 8);
const BOTTLE_RIGHT_LYING = bottleLabel([4005, 55, 4720, 490], 28, 6.5, 8);
const BOTTLE_RIGHT_UP = bottleLabel([4135, -300, 4505, 395], 86, 6.5, 8);

/** A stamp of the game over: one big red word in brush letters with a white edge. */
const STAMP: Look = { font: MARKER, edges: [{ px: 9, paint: WHITE }] };
const stamp = (en: string): Part => ({ labels: [{ en, w: 330, size: 150, color: RED, look: STAMP }] });
/** The big words behind Cirno and on the cliff: heavy letters with a white edge and a thin dark rim, a little
 *  uneven as the brush letters of the movie are. */
const bigWord = (rim: Rgba): Look => ({
  font: HEAVY, edges: [{ px: 5.5, paint: rim }, { px: 4.5, paint: WHITE }],
  each: (i) => ({ turn: [-4, 3, -2, 4, -3, 2, -1][i % 7]!, dy: [0, -2, 1, -1, 2, 0, -2][i % 7]! }),
});
/** The chalk: hand-drawn white letters, bold by an edge of their colour. */
const CHALK_WHITE: Rgba = [240, 240, 235, 255];
const CHALK_LOOK: Look = { font: HAND, face: CHALK_WHITE, edges: [{ px: 1.4, paint: CHALK_WHITE }] };

/** The lines of the game over menu (the twips of its shapes), in heavy gothic with a light rim & black drop shadow. */
const TITLE_LOOK: Look = {
  font: HEAVY, face: WHITE,
  edges: [{ px: 1.5, paint: BLACK, dx: 2, dy: 2 }, { px: 1.4, paint: BLACK }],
};
const TITLE: Label = { en: 'Beaten Black and Blue', area: [0, 453, 1261, 778], w: 125, size: 15, align: 'left', color: WHITE, look: TITLE_LOOK };
/** A line of the menu: heavy dark grey with a light rim and black drop shadow (pink for chosen line). */
const optionLook = (color: Rgba): Look => ({
  font: HEAVY, face: color,
  edges: [{ px: 1.4, paint: BLACK, dx: 1.8, dy: 1.8 }, { px: 1.3, paint: [235, 235, 230, 255] }],
});
const option = (en: string, area: Area, color = GREY): Label => ({ en, area, w: 205, size: 18, align: 'left', color, look: optionLook(color) });
const CONTINUE = option('Continue and try again', [471, 1309, 2984, 1627]);
const RETURN = option('Return to the title', [485, 1939, 2670, 2268]);
const SAVE = option('Save the replay', [520, 2473, 3290, 2805]);
const RESTART = option('Start over from the top', [469, 3117, 2997, 3430]);
/** The Japanese glyphs of the menu: white, black, grey and pink fills (the English lines under them are olive or
 *  gold; "Game Over" is pink, but outside these boxes). */
const MENU_INK = [0xffffff, 0x000000, 0x3e413e, 0xed8887];
const menuCuts = (...areas: Area[]): Cut[] => areas.map((area) => ({ area, colors: MENU_INK }));
const TITLE_CUT: Area = [-20, 440, 1300, 790];
const OPTION_CUTS: Area[] = [[440, 1290, 3350, 1640], [440, 1920, 2700, 2275], [440, 2460, 3350, 2815], [440, 3100, 3050, 3440]];
/** The ink of the title: the glyphs, their white rim and their lavender outline (the crystals have them too, outside
 *  these boxes). */
const LOGO_INK = [0xffffff, 0xa1a9d1, 0x3c65ac];
const LOGO: Rgba = [60, 101, 172, 255];
/** The title: pop white letters with a blue edge and a lavender halo. */
const LOGO_LOOK: Look = {
  font: POP, face: WHITE,
  edges: [{ px: 6.5, paint: [161, 169, 209, 255] }, { px: 4.5, paint: LOGO }],
};
/** The three lines of chalk (white, staggered as Cirno wrote them). */
const CHALK: Part = {
  labels: [
    { en: 'teh stongest', area: [0, 0, 2173, 550], size: 36, align: 'left', color: WHITE, look: CHALK_LOOK },
    { en: 'mafs', area: [743, 754, 2422, 1328], size: 36, align: 'left', color: WHITE, look: CHALK_LOOK },
    { en: 'clas', area: [1767, 1350, 3902, 1960], size: 36, align: 'left', color: WHITE, look: CHALK_LOOK },
  ],
};

/** The letters of the end card, white with a blue edge or blue with a white one, as the lines in English of the movie. */
const CARD_LOOK: Look = { font: POP, edges: [{ px: 1.8, paint: BLUE }] };
const CARD_BLUE: Look = { font: POP, edges: [{ px: 2.2, paint: WHITE }] };

/** The lines of the end card, moved by `dx`, `dy` twips (the card as it comes in is the same art at another place). */
function endCard(dx: number, dy: number): Part {
  const at = ([x0, y0, x1, y1]: Area): Area => [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
  const line = (en: string, area: Area): Label => ({ en, area: at(area), size: 19, align: 'left', color: WHITE, look: CARD_LOOK });
  return {
    cut: ([[3200, 1160, 6560, 1780], [3530, 1870, 9300, 2310], [4030, 2340, 8660, 2790], [4030, 2830, 9360, 3300], [4020, 3870, 7180, 4330]] satisfies Area[]).map((a) => ({ area: at(a) })),
    labels: [
      { en: 'Touhou Hyousetsu Kashuu', area: at([3212, 1175, 7400, 1769]), size: 26, align: 'left', color: BLUE, look: CARD_BLUE },
      line("Cirno's Perfect Math Class", [3549, 1881, 9291, 2296]),
      line('Original Work : Team Shanghai Alice ZUN', [4058, 2355, 9291, 2773]),
      line('Original Song : EoSD “Tomboyish Girl in Love”', [4041, 2842, 9350, 3286]),
      line('Lyrics : Yuuno Yoshimi', [4033, 3885, 7174, 4314]),
    ],
  };
}

/** The English of each shape by character id. */
const PARTS: Record<number, Part> = {
  // the lyric line
  75: lyric("Everyone~! Cirno's Math Class is about to start~!"),
  104: lyric('Aim to be a genius like me, and give it your all!'),
  105: lyric('Sparkle, sparkle, diamond, like a shining star'),
  140: lyric("Glory! My dream school! Somehow I'll get in!"),
  186: lyric('Genius, prodigy, aim for the top, GO GO!!'),
  260: STUPID3,
  288: lyric("Wha-, n-no, I'm not an idiot!"),
  315: STUPID3,
  357: lyric('Whoever calls me an idiot is the idiot!'),
  375: STUPID3,
  430: lyric('What?! Shut up already! You idiot!'),
  447: STUPID2,
  465: STUPID2,
  528: lyric('A bus left the Scarlet Devil Mansion; three got on first'),
  577: lyric('One got off at Hakugyokurou, half a person got on'),
  613: lyric('Two got off at the Yakumos: how many are on now?'),
  644: lyric('The answer, the answer is zero people, zero people'),
  677: lyric('Because, because, the reason is'),
  705: lyric('Gensokyo has no buses'),
  740: lyric('No climax, no punchline, no meaning at all'),
  757: lyric("All you need is characters that stand out"),
  771: lyric('With pep you can do anything! 1, 2, 9!'),
  841: lyric('Round go the clock hands, round and round goes my head'),
  847: lyric("After all, I've only got two round little eyes"),
  933: lyric("But three hands? It's all gibberish to me"),
  962: lyric('Problem after problem, and the lesson goes on and on'),
  1035: lyric('In a freezing room'),
  1074: lyric('Never minding the chilly temperature or the time'),
  1131: lyric('Take it easy!'),
  1174: STUPID3,
  1207: STUPID1,
  1226: STUPID3,
  1251: STUPID1,
  1271: STUPID3,
  1288: lyric("Fine, call me an idiot then! I don't care!"),
  1305: STUPID1,
  1322: STUPID1,
  // the drink of Cirno: 国士無双 MAX on the white label of the green bottle (770: held, 806: drinking, 810: 3 on floor)
  // Keeps the original white label contour & olive-grey border shading intact; cuts only the red kanji and tiny inner glyph holes.
  770: { cut: BOTTLE_MAIN.cut, labels: [BOTTLE_MAIN.label] },
  806: { cut: BOTTLE_MAIN.cut, labels: [BOTTLE_MAIN.label] },
  810: {
    cut: [...BOTTLE_LEFT.cut, ...BOTTLE_RIGHT_LYING.cut, ...BOTTLE_RIGHT_UP.cut],
    labels: [BOTTLE_LEFT.label, BOTTLE_RIGHT_LYING.label, BOTTLE_RIGHT_UP.label],
  },
  // the strips of the chorus: eight times ⑨バカ ("idiot"); the ⑨ stays
  259: {
    cut: Array.from({ length: 8 }, (_, k) => ({ area: [-8030 + k * 2199, -320, -6640 + k * 2199, 320] satisfies Area })),
    labels: Array.from({ length: 8 }, (_, k): Label => ({
      en: 'IDIOT', area: [-8030 + k * 2199, -320, -6640 + k * 2199, 320], size: 30, color: [94, 145, 195, 255],
      look: { font: HEAVY, edges: [{ px: 1.6, paint: WHITE }] },
    })),
  },
  // the quality menu of the first frame
  4: { cut: [{ area: [4300, 4800, 5300, 5400] }], labels: [{ en: 'Quality', area: [3900, 4853, 5480, 5344], size: 17, color: BLUE, look: CARD_BLUE }] },
  // the chalk board of the first scene, in Cirno's hand (she cannot spell); it shakes between two shapes
  94: CHALK,
  95: CHALK,
  96: CHALK,
  // the sign on the cliff: "on top of the world", read "top"
  221: {
    labels: [
      { en: 'TOP', area: [-572, -899, 713, -430], color: [108, 0, 0, 255], look: bigWord([108, 0, 0, 255]) },
      { en: 'Cloud Nine', area: [-1319, -430, 1320, 430], w: 160, color: [108, 0, 0, 255], look: bigWord([108, 0, 0, 255]) },
    ],
  },
  // the note on Meiling's face: "minding the house" (hand-written note)
  573: { cut: [{ area: [990, 1290, 1420, 2420], colors: [0x000000, 0xffffff] }], labels: [{ en: 'Minding\nthe\nhouse', area: [700, 1250, 1750, 2450], size: 16, color: BLACK, look: { font: HAND, edges: [{ px: 0.6, paint: BLACK }] } }] },
  // the title: the ⑨ swirl and the crystals stay; its white halo (109) has the shapes of the glyphs, so it goes
  109: { labels: [] },
  110: {
    cut: [
      ...([[-100, -100, 3700, 1700], [600, 1300, 7400, 2700], [3600, 2400, 8600, 3950]] satisfies Area[]).map((area) => ({ area, colors: LOGO_INK })),
      // strip the concentric blue rings with Japanese-glyph cutouts so we can draw clean rings without cutouts
      { area: [2400, 100, 6200, 3900], colors: [0x9fb4d6, 0x5f8bc0] },
    ],
    backdrop: [
      { paths: [[...circle(4300, 2000, 1860), ...circle(4300, 2000, 1520)], [...circle(4300, 2000, 1180), ...circle(4300, 2000, 840)], circle(4300, 2000, 500)], color: [95, 139, 192, 255] },
      { paths: [[...circle(4300, 2000, 1520), ...circle(4300, 2000, 1180)], [...circle(4300, 2000, 840), ...circle(4300, 2000, 500)]], color: [159, 180, 214, 255] },
    ],
    labels: [
      { en: "Cirno's", area: [0, 450, 3600, 1590], size: 52, align: 'left', color: LOGO, look: LOGO_LOOK },
      { en: 'Perfect', area: [730, 1490, 7310, 2560], size: 52, color: LOGO, look: LOGO_LOOK },
      { en: 'Math Class', area: [3700, 2530, 8525, 3640], size: 52, align: 'right', color: LOGO, look: LOGO_LOOK },
    ],
  },
  // the two words behind Cirno
  187: { labels: [{ en: 'GENIUS', w: 150, size: 60, color: [191, 17, 11, 255], look: bigWord([60, 10, 5, 255]) }] },
  197: { labels: [{ en: 'PRODIGY', w: 150, size: 60, color: [60, 101, 172, 255], look: bigWord([20, 35, 70, 255]) }] },
  // the sign that comes up after them: "idiot"
  207: { labels: [{ en: 'IDIOT', w: 140, size: 50, color: [216, 215, 10, 255], look: bigWord([70, 70, 0, 255]) }] },
  // the answer box: the glyph in the red tile, and the number of people
  662: { cut: [{ area: [-2630, -225, -2170, 215] }], labels: [{ en: 'A', area: [-2630, -225, -2170, 215], size: 22, color: [211, 31, 8, 255], look: { font: HEAVY } }] },
  671: { labels: [{ en: '0 people', w: 120, size: 22, color: WHITE, look: { font: HEAVY, edges: [{ px: 3, paint: BLACK }] } }] },
  // Keine's chalk board: notes on Earth Defense Force 3
  1009: {
    cut: [{ area: [6550, 2934, 10560, 4550], colors: [0xffffff] }, { area: [6550, 4550, 7900, 5072], colors: [0xffffff] }],
    labels: [{
      en: [
        'MISSION 69  Scorching Heat',
        'Ranger - UMAX-A, Lysander F',
        'Thin out the UFOs and flying ants with the UMAX-A, circle the edge in a tank. Snipe ants and Deroy.',
        'After the Deroy falls, take the bike; snipe the elites and carriers from the edge.',
        '',
        'MISSION 70  Total Encirclement',
        'Ranger - UMAX-A + Lysander F, or Volcano 6W + Lysander F',
        'Break out toward the bike. Kill the UFOs, then the spiders.',
        'Snipe bomber UFOs from the edge. Giant spider > Daroga > dragons',
        '',
        'MISSION 71  Imperial City',
        'Ranger - two Lysander F',
        'GOOD LUCK!',
      ].join('\n'),
      area: [6559, 2977, 10600, 5053], size: 7.4, align: 'left', color: WHITE, keep: { first: 3090, lead: 164.6 }, look: { font: HAND, bold: 0.12 },
    }],
  },
  // the board of the last joke
  1129: {
    cut: [{ area: [6900, 3300, 10700, 4500], colors: [0xffffff] }],
    labels: [
      { en: 'This punchline again?!', area: [7003, 3365, 10184, 3682], align: 'right', color: WHITE, look: CHALK_LOOK },
      { en: 'Sorry for yet another awful gag', area: [7644, 3885, 10412, 4073], align: 'right', color: WHITE, look: CHALK_LOOK },
      { en: 'Please enjoy Touhou Bougetsushou too', area: [8600, 4270, 10567, 4420], align: 'right', color: WHITE, look: CHALK_LOOK },
    ],
  },
  // "Settled": the red word and its outline over "KNOCK OUT"
  1159: {
    labels: [{
      en: 'SETTLED', w: 380, size: 120, color: WHITE,
      look: { font: MINCHO, edges: [{ px: 6, paint: [83, 10, 5, 255] }, { px: 4.5, paint: [248, 69, 63, 255] }, { px: 1.5, paint: [83, 10, 5, 255] }] },
    }],
  },
  1160: { cut: [{ area: [0, 0, 6700, 4500] }], labels: [] },
  // the game over: four stamps, the menu as it zooms in, the lines that fly in, the chosen line
  475: stamp('BEATEN'),
  476: stamp('BLACK'),
  477: stamp('AND'),
  478: stamp('BLUE'),
  480: { cut: menuCuts(TITLE_CUT, ...OPTION_CUTS), labels: [TITLE, CONTINUE, RETURN, SAVE, RESTART] },
  // the chosen line: pink glyphs (shapes 481, 484 of their own) on the grey glyphs of the menu. The English pink line
  // is the grey line in pink at the same place (its box moved into the space of the pink shape), so it covers it
  481: { labels: [{ ...CONTINUE, area: [-1236, -139, 1277, 179], color: PINK, look: optionLook(PINK) }] },
  482: { labels: [{ en: 'Beaten Black and Blue', w: 110, size: 20, color: RED, look: { font: MARKER, edges: [{ px: 2.2, paint: WHITE }] } }] },
  483: { cut: menuCuts(...OPTION_CUTS.slice(1)), labels: [RETURN, SAVE, RESTART] },
  484: { labels: [{ ...RETURN, area: [-1072, -149, 1113, 180], color: PINK, look: optionLook(PINK) }] },
  485: { cut: menuCuts(TITLE_CUT, OPTION_CUTS[0]!), labels: [TITLE, CONTINUE] },
  486: { cut: menuCuts(OPTION_CUTS[0]!), labels: [CONTINUE] },
  1327: { cut: menuCuts(OPTION_CUTS[1]!), labels: [{ ...RETURN, color: PINK, look: optionLook(PINK) }] },
  // the end card: as it comes in (1345) and as it stays (1357)
  1345: endCard(-6480, -4047),
  1357: endCard(0, 0),
  // the two links of the end card
  1347: { cut: [{ area: [380, -10, 3400, 390] }], labels: [{ en: '“Touhou Hyousetsu Kashuu” special site', area: [440, 0, 4400, 378], size: 15, align: 'left', color: BLUE, look: CARD_BLUE }] },
  1351: { cut: [{ area: [380, -10, 3500, 390] }], labels: [{ en: 'IOSYS official site', area: [440, 0, 4400, 378], size: 15, align: 'left', color: BLUE, look: CARD_BLUE }] },
};

/** A label ready to add: its text and the outlines of its object. */
interface Ready { char: number; filters: Filter[] | undefined }

/** What a character of the movie becomes: the shape without its glyphs (none when the whole shape goes) and the
 *  labels to add over it. */
interface Plan { shape: number | null; labels: Ready[] }

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'iosys_toho9_sansuukyoushitsu',
  load: (define, doc) => {
    const font = define(ROUND);
    const plans = new Map<number, Plan>();
    for (const [id, part] of Object.entries(PARTS)) {
      const jp = shapeOf(doc, Number(id), 'english');
      const labels = part.labels.map((l) => {
        const f = outlines(l);
        return { char: define(label(l, jp.bounds, font)).id, filters: f.length ? f : undefined };
      });
      let shape = part.cut ? strip(jp, part.cut) : null;
      if (shape && part.backdrop) {
        for (const b of part.backdrop) {
          const style: number = shape.fills.length;
          shape = { ...shape, fills: [...shape.fills, { type: 'solid', color: b.color }], paths: [...shape.paths, { kind: 'fill', style, path: b.paths.flat() }] };
        }
      }
      plans.set(Number(id), { shape: shape ? define(shape).id : null, labels });
    }
    /** The objects of the planned characters (and the depths of their parents), found on each tick. */
    const found: { at: number[]; c: Instance }[] = [];
    const find = (n: Instance, at: number[]) => {
      for (const c of n.children.values()) {
        if (plans.has(c.char) && c.clip === undefined) found.push({ at, c });
        else if (c.children.size) find(c, [...at, c.depth]);
      }
    };
    const loader = blankLoader(define);
    return (tick, f) => {
      loader(tick, f);
      smoothStrips(tick, f);
      found.length = 0;
      find(f.root, []);
      for (const { at, c } of found) {
        const plan = plans.get(c.char)!;
        const path = [...at, c.depth];
        // a shape that is all glyphs and has one label: the label takes its place
        if (plan.shape === null && plan.labels.length === 1) {
          const l = plan.labels[0]!;
          f.edit({ path }, (m) => {
            m.char = l.char;
            if (l.filters) m.filters = m.filters ? [...m.filters, ...l.filters] : l.filters;
          });
          continue;
        }
        if (plan.shape === null) f.remove({ path });
        else f.edit({ path }, (m) => { m.char = plan.shape!; });
        plan.labels.forEach((l, i) => {
          const o = object({ char: l.char, depth: c.depth + 0.5 + i / 100, matrix: c.matrix, cx: c.cx });
          o.visible = c.visible;
          o.filters = l.filters && c.filters ? [...c.filters, ...l.filters] : l.filters ?? c.filters;
          f.add(o, at);
        });
      }
    };
  },
});
