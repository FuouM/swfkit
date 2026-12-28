// Ultimate Yakiniku Restaurant in English. The movie draws every text as a shape. The mod puts an English shape in
// place of each such shape under the same id, so every object keeps its place, motion, colour transform and filters, and
// the mods after this one still find it. The translations are by the author of this mod.
import type { PathData, Rgba, Shape } from '../../src/format/doc';
import { defineMod } from '../../src/mod';
import { HAND } from '../fonts/hand';
import { MARKER } from '../fonts/marker';
import { MINCHO } from '../fonts/mincho';
import { POP } from '../fonts/pop';
import { ROUND } from '../fonts/round';
import { blankLoader } from '../iosys_toho9_sansuukyoushitsu/fit';
import { mapShape, pathBox, shapeOf, solid, subpaths } from '../kit';
import { joinShapes, lettering, letterShapes, type Edge, type LetterStyle } from '../letter';
import { subtitle } from '../sub';
import { bottles, corners, erase, line, outlined, over, patch, seal, type Bottle } from './labels';
import { EDGES, LYRIC_STYLE, RED, uneven, WHITE } from './sub';

/** What a shape of the movie becomes. */
type Part = (s: Shape) => Shape;

const lyric = (en: string): Part => () => subtitle(en, 240, 354, LYRIC_STYLE);
const RIN8 = lyric('Rin rin ri-rin, rin rin ri-rin rin');
const RIN7 = lyric('Rin rin ri-rin, rin ri-ri-ri-rin');

/** The lyric line `en` with a drawn star after it. */
function starred(en: string): Shape {
  const words = subtitle(en, 230, 354, LYRIC_STYLE), cx = words.bounds.xmax / 20 + 5, cy = 347.5;
  const star: PathData = [];
  for (let i = 0; i <= 10; i++) {
    const a = ((i % 10) * Math.PI) / 5 - Math.PI / 2, r = i % 2 ? 2.9 : 6.6;
    star.push(i ? 1 : 0, Math.round((cx + r * Math.cos(a)) * 20), Math.round((cy + r * Math.sin(a)) * 20));
  }
  return joinShapes([outlined(star, RED, LYRIC_STYLE.edges!), words]);
}

/** The credits: the hand letters of the lyric line. */
const CREDIT: LetterStyle = { font: HAND, size: 15, face: RED, bold: 0.18, wordSpace: 0.52, tracking: 0.4, each: uneven, edges: EDGES };
/** Lines of a credit, each `[text, x, baseline, width, size]` (px). */
const credits = (...lines: readonly (readonly [string, number, number, number, number?])[]): Shape =>
  joinShapes(lines.map(([en, x, y, width, size]) => line(en, x, y, width, size ? { ...CREDIT, size } : CREDIT)));

/** The dark red of the restaurant: the logo, the curtain and the seals. */
const BRICK: Rgba = [153, 30, 7, 255];

/** The logo: brush letters. The words build up letter by letter over ten shapes, then the white edge fades in. The
 *  shapes with the edge and the four parts of the last word have their origin in the middle of their glyphs. */
const LOGO_EDGE = 1.35;
const LOGO_STYLE: LetterStyle = { font: MARKER, size: 9, face: BRICK, bold: 0.12, each: (i) => ({ turn: [-3, 2, -1, 3, -2][i % 5]!, dy: [0, 0.2, -0.2][i % 3]! }) };
const white = (s: LetterStyle, px = LOGO_EDGE): LetterStyle => ({ ...s, face: WHITE, bold: undefined, edges: [{ px, paint: WHITE }] });
const TOP_LINES: readonly [string, LetterStyle][] = [
  ['Ultimate Yakiniku', { ...LOGO_STYLE, x: -221, y: -150.9, width: 82 }],
  ['Restaurant!', { ...LOGO_STYLE, x: -210, y: -143.2, width: 52 }],
];
const topLines = (change: (s: LetterStyle) => LetterStyle = (s) => s) => TOP_LINES.flatMap(([en, s]) => letterShapes(en, change(s)));
const topStep = (k: number): Part => () => { const all = topLines(); return joinShapes(all.slice(0, Math.ceil((all.length * k) / 10))); };
const ORIN: LetterStyle = { ...LOGO_STYLE, size: 9.4, x: -259, y: -134.6, turn: -12 };
const orinStep = (n: number): Part => () => joinShapes(letterShapes("Orin's", ORIN).slice(0, n));
/** "HELL DINER!": as tall as the Japanese word. */
const HELL_AT = { x: -208.5, y: -130 } as const;
const HELL: LetterStyle = { ...LOGO_STYLE, size: 11.8, bold: 0.35, warp: (x, y) => [HELL_AT.x + x, HELL_AT.y + y * 1.75] };
const hellPart = (from: number, to: number, cx: number, cy: number): Part => () => moved(joinShapes(letterShapes('HELL DINER!', HELL).slice(from, to)), -cx, -cy);
/** Shape `s` moved by `dx`, `dy` px. */
function moved(s: Shape, dx: number, dy: number): Shape {
  const X = Math.round(dx * 20), Y = Math.round(dy * 20), b = s.bounds;
  return { ...mapShape(s, (x, y) => [x + X, y + Y]), bounds: { xmin: b.xmin + X, xmax: b.xmax + X, ymin: b.ymin + Y, ymax: b.ymax + Y } };
}

/** The curtain at the door: one word on each of its three cloths, as tall as the Japanese letters, with their dark
 *  blue edge. */
const curtain = (en: string, x: number, y: number, wide: number, high: number): Part => (s) => {
  const style: LetterStyle = { font: ROUND, size: 60, face: BRICK };
  const plain = lettering(en, style), w = (plain.bounds.xmax - plain.bounds.xmin) / 20, h = (plain.bounds.ymax - plain.bounds.ymin) / 20;
  const word = lettering(en, {
    ...style, bold: 1.7, edges: [{ px: 7, paint: [68, 81, 106, 255] }],
    warp: (px, py) => [x + (px * wide) / w, y + (py * high) / h],
  });
  return over(erase(s, [-76, -108, 70, 34], 136), [word]);
};

/** The seal on the aprons, on the curtain and in the frame. */
const SEAL_BLUE = 0x758cb6, SEAL_RED = 0x991e07, CLOTH: Rgba = [68, 81, 106, 255];
const apron = (quad?: Parameters<typeof seal>[5]): Part => (s) =>
  seal(s, SEAL_RED, SEAL_BLUE, CLOTH, { font: ROUND, bold: 0.18, edges: [{ px: 0.95, paint: [117, 140, 182, 255] }] }, quad);
const APRON = apron();
/** The aprons of Utsuho and of Satori hang askew. */
const APRON_UTSUHO = apron([[0, 0.05], [0.96, 0], [0.02, 0.83], [1, 1]]), APRON_SATORI = apron([[0, 0.08], [0.97, 0], [0.03, 1], [1, 0.95]]);

/** The bottles: condensed heavy letters in the black and white of the glyphs. */
const BOTTLE: Omit<LetterStyle, 'size'> = { font: ROUND, face: [39, 24, 18, 255], bold: 0.14, edges: [{ px: 0.75, paint: WHITE }] };
const bottle = (...all: Bottle[]): Part => (s) => bottles(s, all, BOTTLE);

/** The spray bottle: a slanted blue brand name in the white edge of the glyphs. */
const SPRAY_BLUE = 0x1967a6;
const spray = (cx: number, cy: number): Part => (s) => {
  const area = [cx - 16, cy - 14, cx + 16, cy + 14] as const;
  return over(over(erase(erase(s, area, 12, [SPRAY_BLUE]), area, 9, [0xffffff]), [
    lettering('Fabreeze', { font: MARKER, size: 5.6, face: [25, 103, 166, 255], bold: 0.12, edges: [{ px: 0.9, paint: WHITE }], x: cx, y: cy, turn: 33, slant: 0.3 }),
  ]), [patch([[cx - 8, cy - 9], [cx + 10, cy + 1], [cx + 6, cy + 8], [cx - 12, cy - 2]], WHITE)], 0);
};

/** The bag of salt. `k`, `dx`, `dy`: the place of the print that stands alone over the empty bag, in the units of the
 *  full bag (px). */
const SALT_RED: Rgba = [243, 26, 48, 255], SALT_BLUE: Rgba = [51, 50, 147, 255];
const salt = (k: number, dx: number, dy: number, paper?: Rgba): Part => (s) => {
  const at = (x: number, y: number): [number, number] => [x * k + dx, y * k + dy];
  const [x0, y0] = at(43, 127.4), [x1, y1] = at(76.5, 144.6);
  const word = (en: string, x: number, y: number, style: Omit<LetterStyle, 'x' | 'y'>) => {
    const [X, Y] = at(x, y);
    return lettering(en, { ...style, size: style.size * k, width: (style.width ?? 60) * k, x: X, y: Y });
  };
  const bag = erase(s, [x0, y0, x1, y1], 16 * k);
  return over(paper ? over(bag, [patch(corners([x0, y0, x1, y1]), paper)], 0) : bag, [
    word('With bittern for a natural taste', 58.7, 129.3, { font: MINCHO, size: 2.5, width: 27, face: SALT_BLUE, faceOf: (i) => (i >= 4 && i < 11 ? SALT_RED : SALT_BLUE) }),
    word('Higashikata', 51, 133.4, { font: HAND, size: 3.4, face: SALT_BLUE, bold: 0.12, turn: -3 }),
    word('TOUHOU SALT', 59, 139.4, { font: MARKER, size: 6.6, width: 30, face: SALT_RED, bold: 0.12 }),
  ]);
};

/** The control rod: "八咫烏 Presents". The word "Presents" stays. */
const rod = (area: readonly [number, number, number, number], x: number, y: number, turn: number, width: number): Part => (s) =>
  over(erase(s, area, 10, [0xe0552c, 0x8b351b]), [lettering('Yatagarasu', { font: HAND, size: 9, width, face: [139, 53, 27, 255], bold: 0.16, x, y, turn })]);

/** The letters on the fans: thick strokes with round ends and a pale edge. */
const fan = (en: string, x: number, y: number, turn: number): Part => () =>
  lettering(en, { font: ROUND, size: 15, face: [250, 106, 95, 255], bold: 0.55, edges: [{ px: 2.3, paint: [249, 199, 191, 255] }], x, y, turn });

/** The sign at the door: upright letters on top of each other. */
const sign = (en: string, high: number): Part => () => {
  const n = en.length, dark: Edge = { px: 3.2, paint: [42, 10, 1, 255] };
  return joinShapes([...en].map((ch, i) => {
    const plain = lettering(ch, { font: POP, size: 60, face: BRICK }), w = (plain.bounds.xmax - plain.bounds.xmin) / 20, h = (plain.bounds.ymax - plain.bounds.ymin) / 20;
    const y = ((i + 0.5) / n - 0.5) * 204;
    return lettering(ch, { font: POP, size: 60, face: [174, 37, 6, 255], bold: 0.8, edges: [dark], warp: (px, py) => [(px * 50) / Math.max(w, 34), y + (py * high) / h] });
  }));
};

/** The order of the court. */
const INK: Rgba = [0, 0, 0, 255], STAMP: Rgba = [191, 11, 10, 255];
const order: Part = (s) => {
  const print: LetterStyle = { font: MINCHO, size: 2.35, face: INK, bold: 0.05, wordSpace: 0.32 };
  const at = (en: string, y: number, style: Partial<LetterStyle> = {}, x = 92.6, width = 40.6) => line(en, x, y, width, { ...print, ...style });
  // the paper is over the dress: the patch goes just under it
  const paper = s.paths.findIndex((p) => subpaths(p.path).some((c) => { const b = pathBox(c); return b.xmin > 1760 && b.xmax < 2700 && b.ymax - b.ymin > 1140; }));
  return over(over(erase(s, [90.8, 102.6, 139.4, 154.8], 5.5), [
    lettering('BUSINESS SUSPENSION ORDER', { ...print, size: 3.5, width: 38, face: STAMP, bold: 0.09, x: 112.6, y: 105.6 }),
    at('To: Rin Kaenbyou,', 112.8), at("Proprietor, Orin's Hell Diner", 116.4),
    at('· Fraudulent labelling of goods', 121.6), at('· Foreign matter in the food', 126.8), at('· Zombie Fairies too hard to dodge', 132),
    at('· A real pain right before the Stage 6 boss', 137.2), at('· Pattern on clothes a bother to draw', 142.4),
    at('We hereby order a suspension of business.', 147.8, { faceOf: (i) => (i >= 14 && i < 34 ? STAMP : INK) }),
    at('Court of Gensokyo', 153, {}, 106, 20),
    lettering('EIKI\nSHIKI', { font: MINCHO, size: 1.9, lead: 1.9, face: STAMP, x: 130.4, y: 152 }),
  ]), [patch(corners([91.4, 103, 133, 155]), WHITE)], Math.max(paper, 0));
};

/** The credits of the end card. The card comes in from the left as a shape of its own with the same art. */
const endCard = (dx: number, dy: number): Part => () => moved(credits(
  ['Touhou Chouto Maten', 224, 80, 200, 20],
  ['Ultimate Yakiniku Restaurant!', 249, 99, 225, 13], ["Orin's Hell Diner!", 249, 115.5, 225, 13],
  ['Original work: Team Shanghai Alice  ZUN', 262, 134, 213, 13],
  ['Original music: Subterranean Animism', 262, 151, 213, 13],
  ['“Corpse Voyage ~ Be of good cheer!”', 274, 168, 201, 13], ['“Lullaby of Deserted Hell”', 274, 185, 201, 13],
  ['Arrange: ARM', 262, 202, 200, 13], ['Lyrics: Yuuno Yoshimi', 262, 218.5, 200, 13], ['Vocal: Akane Fujieda', 262, 235, 200, 13],
), dx, dy);
/** A link of the end card: its icon stays. */
const link = (en: string): Part => (s) => over(erase(s, [18, -2, 172, 21]), [line(en, 22, 14.4, 146, { ...CREDIT, size: 15 })]);

/** The English of each shape by character id. */
const PARTS: Readonly<Record<number, Part>> = {
  // the lyric line
  61: lyric('Welcome~! Table for one today?'),
  87: lyric('Would you like that well done? Or left half raw?'),
  102: lyric('This way, down to the depths of Hell! Party of one~!'),
  119: RIN8, 160: RIN7, 166: RIN8, 176: RIN7,
  218: lyric('Meaty, meaty, meaty, meaty yakiniku is'),
  293: lyric('the ultimate in gourmet! (Rin-rin!)'),
  367: lyric('Eat it up (eat it up)! Drink up (drink up)!'),
  401: lyric('Heave-ho, all night long! Full of pep!'),
  510: lyric('Hey! One order of offal, here you go!'),
  535: lyric('Fresh off the cart, straight to you: our secret meat!'),
  546: lyric('Lots and lots of nice fresh meat (heave-ho!)'),
  598: lyric('Get the stock in, get it prepped (heave-ho!)'),
  628: lyric('Season it good and strong now (heave-ho!)'),
  685: lyric('Got to cover up that smell (heave-ho!)'),
  736: lyric("It's a carnival! A festival! Hah!"),
  823: lyric("Open for business! Okuu's Mega Flare"),
  873: lyric("Flame-grilled! But the fire's too strong, it's burnt"),
  952: lyric("It's always like this, so never mind, meow-meow"),
  1026: lyric('Meow, meowy, meow-meow-meow'),
  1047: lyric('Meaty, meaty, meaty, meaty, eighteen meats:'),
  1093: lyric("it's the supreme menu! (Rin-rin!)"),
  1140: lyric('Grill it (grill it)! Burn it (burn it)! There, see?'),
  1223: lyric('As many slices as you like!'),
  1284: lyric("Ran, Ran, just look at the state you're in"),
  1410: lyric('Clean your plate, leave not a scrap! (Rin-rin!)'),
  1465: lyric('Eat it up (eat it up)! Drink up (drink up)!'),
  1503: lyric('Everybody, Namu Amida! Rest in peace'),
  1556: lyric('Your bill comes to one million yen~!'),
  1564: lyric("Oh my, you can't pay? Is that so!"),
  1589: () => starred('That saves us the trouble of stocking up on meat'),
  // the credits of the first scene
  76: () => credits(['Original work: Touhou Chireiden', -99, -17, 200, 14.5], ['~ Subterranean Animism.', -99, 4, 200, 14.5], ['Team Shanghai Alice  ZUN', -90, 29, 190, 14.5]),
  88: () => credits(['Original music: Touhou Chireiden', -121, -17, 242, 15], ['Corpse Voyage ~ Be of good cheer!', -121, 6, 242, 15], ['Lullaby of Deserted Hell', -121, 29, 242, 15]),
  89: () => credits(
    ["Song: Ultimate Yakiniku Restaurant! Orin's Hell Diner!", -166, -39, 332, 14], ['From IOSYS “Touhou Chouto Maten”', -166, -16.5, 300, 14],
    ['Arrange: ARM', -166, 5.5, 200, 14], ['Lyrics: Yuuno Yoshimi', -166, 27, 200, 14], ['Vocal: Akane Fujieda', -166, 49, 200, 14],
  ),
  114: (s) => over(erase(s, [-40, -28, 40, -5]), [lettering('Animation by', { ...CREDIT, x: 0, y: -15.5 })]),
  // the curtain at the door, the framed sign and the aprons
  48: curtain("ORIN'S", -3, -37, 116, 82),
  47: curtain('HELL', -4, -40, 112, 92),
  46: (s) => {
    const cloth = curtain('DINER', 4, -38, 118, 84)(s);
    return seal(cloth, SEAL_RED, 0x44516a, [78, 94, 122, 255], { font: ROUND, bold: 0.35, edges: [{ px: 1.6, paint: [68, 81, 106, 255] }] }, undefined, [-5, 86, 80, 153]);
  },
  49: (s) => seal(s, SEAL_RED, 0xd2b773, [161, 146, 94, 255], { font: ROUND, bold: 0.2, edges: [{ px: 1, paint: [210, 183, 115, 255] }] }),
  ...Object.fromEntries([53, 72, 81, 94, 112, 173, 318, 333, 588, 627, 1558, 1561, 1578, 1600, 1639].map((id) => [id, APRON])),
  ...Object.fromEntries([182, 830, 841, 1596].map((id) => [id, APRON_UTSUHO])),
  ...Object.fromEntries([190, 329, 677, 1591].map((id) => [id, APRON_SATORI])),
  // the logo
  ...Object.fromEntries(Array.from({ length: 10 }, (_, k) => [139 + k, topStep(k + 1)])),
  149: () => moved(joinShapes(topLines(white)), 221.1, 146.9),
  150: orinStep(2), 151: orinStep(4), 152: orinStep(6),
  153: () => moved(joinShapes(letterShapes("Orin's", white(ORIN))), 258.4, 134.8),
  154: hellPart(0, 2, -234.6, -131.2), 155: hellPart(2, 4, -211.7, -130.5), 156: hellPart(4, 9, -191.1, -130), 157: hellPart(9, 10, -175.7, -129.7),
  158: () => moved(joinShapes(letterShapes('HELL DINER!', white(HELL, 1.7))), 209, 130.2),
  159: () => joinShapes(letterShapes('HELL DINER!', HELL)),
  // the scale that Letty stands on
  224: (s) => over(erase(s, [37.5, 12, 61, 63]), [...'THICK'].map((ch, i) => lettering(ch, { font: MARKER, size: 13.5, face: [41, 82, 110, 255], bold: 0.5, edges: [{ px: 2, paint: WHITE }], x: 49.5, y: 18.8 + i * 9.9 }))),
  // the meal tickets of Reimu
  357: (s) => {
    const print = (x: number, y: number, turn: number): Shape => lettering('YAKINIKU SET', { font: ROUND, size: 5, width: 29, face: [179, 18, 9, 255], bold: 0.15, x, y, turn });
    // the paper goes under the outlines of the three tickets
    const papers = s.paths.flatMap((p) => subpaths(p.path)).filter((c) => { const b = pathBox(c); return b.xmin < 240 && b.xmax < 1000 && b.xmax - b.xmin > 600 && b.ymin > 3400; });
    const blank = erase(s, [5, 165, 62, 218], 10.5, [0xb31209, 0xf5b09f, 0xf2f2e8, 0xffffff, 0xf0f0e4]);
    return over(over(blank, papers.map((c) => solid([c], [250, 250, 244, 255])), 0), [print(24.5, 185, 35), print(21.5, 194.6, 20), print(21, 207, 3)]);
  },
  // the bottles: "Ooeyama / kill them all / Hyper Bo..."
  383: bottle([7, 117]), 385: bottle([12, 15]), 449: bottle([7, 28, [-26, 8, 4, 36]]), 474: bottle([8, 0]), 475: bottle([5, 0]),
  473: bottle([27, 0], [36, 0], [47, 0], [56, -80]), 488: bottle([27, 0], [36, 0], [47, 0], [56, -80]),
  1397: bottle([110, -85], [119, 100]), 1463: bottle([12, -30]),
  1480: bottle(...[7, 16, 26, 36, 47, 57, 66, 77, 86, 96, 107, 153, 163, 172, 182, 192, 202].map((k): Bottle => [k, 0]), [116, -80]),
  1427: bottle([8, 180]), 1435: bottle([7, 180]),
  // the sign at the door
  822: sign('CLOSED', 27), 825: sign('OPEN', 41),
  // the control rod of Utsuho
  828: rod([-6, -48, 14, -7.5], 3.1, -26.8, 77, 36),
  887: rod([-22, 1.9, 1.6, 21], -9.8, 11.2, -29.6, 23),
  // the salt of Parsee and the spray of Yuugi
  635: salt(1, 0, 0, [240, 246, 248, 255]), 643: salt(1.0866, 128.5, -143.6),
  704: spray(-13.5, 8.6), 709: spray(29, 178), 715: spray(29, 178), 717: spray(29, 178), 719: spray(29, 178), 721: spray(29, 178), 722: spray(29, 178),
  // the fans of Yuyuko: "kill" and "all"
  1524: fan('ALL', -6, 10, -24), 1525: fan('KILL', -4, 11, 14),
  // the order that Komachi holds up
  1627: order,
  // the end card
  1655: endCard(-344, -158), 1656: endCard(0, 0),
  1644: link('IOSYS official site'), 1647: link('“Touhou Chouto Maten” site'),
};

export default defineMod({
  id: 'english',
  title: 'English',
  movie: 'iosys_toho11_kyuukyokuyakinikurestaurant',
  load: (define, doc, replace) => {
    for (const [id, part] of Object.entries(PARTS)) {
      if (doc.characters[Number(id)]) replace(Number(id), part(shapeOf(doc, Number(id), 'english')));
    }
    return blankLoader(define);
  },
});
