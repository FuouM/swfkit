// Mods: changes to a converted movie that the player applies while it plays. A mod can show more or less than the
// stage (a 16:9 view of a 4:3 movie), add characters to the document (texts in a font of its own, shapes) and edit the
// display list of each tick (hide, replace, move or tint objects, add objects). Mods compose: a list of mods applies
// in order. The edits are pure: a function of the tick only, so a seek shows the same picture as playback.
// The movie's own player steps as without mods; `ModPlayer` copies only the parts of its display list that a mod
// changes (copy on write) and gives the result to the renderers.
import type { ColorTransform, DocCharacter, Font, Matrix, Rect, Rgba, StaticText, SwfDoc, TextRun } from './format/doc';
import { IDENTITY } from './format/reader';
import { clipPlayback, SwfPlayer, type ClipPlayback, type Instance } from './play';
import type { Pen } from './stroker';

/** A box in twips, as `SwfDoc.stage`. */
export interface Box { x: number; y: number; width: number; height: number }

/** Adds a character to the document of the playback and returns it with its new id (the `id` it has is not used). */
export type Define = <T extends DocCharacter>(c: T) => T;

/** Puts character `c` in place of character `id` of the playback (it takes that id). Every object of `id` draws `c`,
 *  and the mods after this one see `c` in `doc`, so their rules that name `id` still apply. */
export type Replace = (id: number, c: DocCharacter) => void;

/** The edit of the display list of tick `tick` (tick 0 shows the first frame to play), through `f`. A pure function
 *  of the tick: it keeps no state between calls. */
export type FrameEdit = (tick: number, f: ModFrame) => void;

export interface Mod {
  /** The name of the mod in the URL (`&mods=english,wide`): lower case letters, digits and `-`. */
  readonly id: string;
  /** The name in the player menu. */
  readonly title: string;
  /** The folder name of the movie. */
  readonly movie: string;
  /** The box (twips) in place of the stage: its aspect sets the drawing buffer (16:9 for a 16:9 mod), and the player
   *  shows it when the mod has no `view`. */
  readonly stage?: Box;
  /** The box (twips) that the renderers fill with the background colour and clip the movie to. Default: `stage`. Make
   *  it larger than `stage` when `view` moves outside `stage`. */
  readonly clip?: Box;
  /** The box (twips, the aspect of `stage`) that tick `tick` shows: a crop or a pan. Default: `stage`. */
  readonly view?: (tick: number) => Box;
  /** The pen of the lines (stroker.ts). `exact`: their width and points keep fractions of a sample, so a line that
   *  scales slowly has no step of its width. Default: the pen of Flash Player. One mod with `exact` sets it for all. */
  readonly pen?: Pen;
  /** Runs once when the playback is made: adds the new characters of the mod through `define` (their ids come after
   *  those of the movie), changes characters in place through `replace`, and returns the edit of each tick.
   *  Precompute here what does not change per tick. `doc`: the movie with the characters of all mods of the playback
   *  (the mods after this one add theirs later). */
  readonly load?: (define: Define, doc: SwfDoc, replace: Replace) => FrameEdit;
}

/** Checks a mod and gives it back. */
export function defineMod(m: Mod): Mod {
  if (!/^[a-z0-9-]+$/.test(m.id)) throw new Error(`mod id ${JSON.stringify(m.id)}: use a-z, 0-9 and -`);
  if (m.stage && (m.stage.width <= 0 || m.stage.height <= 0)) throw new Error(`mod ${m.id}: the stage box is empty`);
  return m;
}

/** The objects that an edit changes. All given fields must match. `path`: the depths from the root (`[87, 27]` is
 *  root/87/27). Without `path` the edit looks at every object below the object at the depths `under` (default: the
 *  whole display list). */
export interface Match {
  path?: readonly number[];
  under?: readonly number[];
  char?: number | ReadonlySet<number>;
  /** The instance name of the place tag. */
  name?: string;
}

/** A new object for `ModFrame.add` (`object`). `matrix` is in the twips of its parent. */
export interface NewObject {
  char: number;
  depth: number;
  matrix?: Matrix;
  cx?: ColorTransform;
  name?: string;
}

/** An object to add to display lists. Make it once (in `load`) and add the same object on each tick. */
export function object(o: NewObject): Instance {
  return {
    char: o.char, depth: o.depth, matrix: o.matrix ?? IDENTITY, cx: o.cx, name: o.name, ratio: 0, visible: true,
    key: `mod:${o.char}:${o.depth}`, frame: 0, playing: false, children: new Map(),
  };
}

function matches(c: Instance, p: Match): boolean {
  if (p.name !== undefined && c.name !== p.name) return false;
  if (p.char === undefined) return true;
  return typeof p.char === 'number' ? c.char === p.char : p.char.has(c.char);
}

/** What an edit does to a matched object: the object to keep (the same one, or a copy) or null to remove it. */
type Act = (c: Instance) => Instance | null;

/**
 * The display list of one tick while the mods edit it. The edits copy an object (and the objects above it) before
 * they change it; the player's own objects stay as they are. An object that this tick copied changes in place.
 */
export class ModFrame {
  private node: Instance;
  /** The objects that this tick made: the edits may change them in place. */
  private own = new Set<Instance>();

  constructor(root: Instance) {
    this.node = root;
  }

  /** The display list as the edits left it so far. Read only: change it through the edits. */
  get root(): Instance {
    return this.node;
  }

  /** Starts the edits of a tick on `root`. */
  reset(root: Instance) {
    this.node = root;
    this.own.clear();
  }

  /** The object at the depths `path` from the root, or undefined. */
  at(path: readonly number[]): Instance | undefined {
    let n: Instance | undefined = this.node;
    for (const d of path) n = n?.children.get(d);
    return n;
  }

  /** Changes the matched objects: `fn` gets a copy of each and changes it (matrix, cx, visible, char, ratio...). */
  edit(p: Match, fn: (c: Instance) => void) {
    this.change(p, (c) => {
      const m = this.mine(c);
      fn(m);
      return m;
    });
  }

  /** Removes the matched objects (and what they hold) from the display list. */
  remove(p: Match) {
    this.change(p, () => null);
  }

  /** Gives each object of character `k` of `chars` the character `chars.get(k)`, in the whole display list. The object
   *  keeps its place, colour transform, filters and children: swap characters of the same kind. */
  swap(chars: ReadonlyMap<number, number>) {
    this.node = this.walk(this.node, (c) => chars.has(c.char), (c) => {
      const m = this.mine(c);
      m.char = chars.get(c.char)!;
      return m;
    });
  }

  /** Adds `obj` (from `object()`) as a child of the object at the depths `under` (default: the root), at its depth.
   *  An object already at that depth goes. Nothing happens when `under` names no object. */
  add(obj: Instance, under: readonly number[] = []) {
    this.node = this.down(this.node, under, 0, under.length, (parent) => {
      const m = this.mine(parent);
      m.children.set(obj.depth, obj);
      return m;
    });
  }

  private change(p: Match, act: Act) {
    const path = p.path;
    if (!path) {
      const under = p.under ?? [];
      this.node = this.down(this.node, under, 0, under.length, (n) => this.walk(n, (c) => matches(c, p), act));
      return;
    }
    if (!path.length) return;
    // down to the parent of the last depth, then act on the child there
    const last = path[path.length - 1]!;
    this.node = this.down(this.node, path, 0, path.length - 1, (parent) => {
      const c = parent.children.get(last);
      if (!c || !matches(c, p)) return parent;
      const r = act(c);
      if (r === c) return parent;
      const m = this.mine(parent);
      if (r) m.children.set(last, r);
      else m.children.delete(last);
      return m;
    });
  }

  /** `n` with `fn` applied to the object at the depths `path[i..end)` below it (copies on the way down when it
   *  changes). */
  private down(n: Instance, path: readonly number[], i: number, end: number, fn: (n: Instance) => Instance): Instance {
    if (i === end) return fn(n);
    const d = path[i]!;
    const c = n.children.get(d);
    if (!c) return n;
    const r = this.down(c, path, i + 1, end, fn);
    if (r === c) return n;
    const m = this.mine(n);
    m.children.set(d, r);
    return m;
  }

  /** `n` with `act` applied to each object below it that passes `test`. */
  private walk(n: Instance, test: (c: Instance) => boolean, act: Act): Instance {
    let out = n;
    for (const [d, c] of n.children) {
      let r = test(c) ? act(c) : c;
      if (r?.children.size) r = this.walk(r, test, act);
      if (r === c) continue;
      out = this.mine(out);
      if (r) out.children.set(d, r);
      else out.children.delete(d);
    }
    return out;
  }

  /** `n` itself when this tick made it, else a copy of it that this tick owns. */
  private mine(n: Instance): Instance {
    if (this.own.has(n)) return n;
    const m: Instance = { ...n, children: new Map(n.children) };
    this.own.add(m);
    return m;
  }
}

/**
 * A player that shows a movie with mods. It steps the movie's own player (`source`), then runs the edits of the mods
 * in order on a copy on write of the display list. Its document is that of the movie with the characters of the mods
 * and with the shown box of the mods as the stage (the renderers clip to it and fill it with the background colour).
 */
export class ModPlayer extends SwfPlayer {
  /** The box that the player shows (twips): the `stage` of the last mod that has one, else the movie stage. */
  readonly box: Box;
  private edits: FrameEdit[];
  private views: ((tick: number) => Box) | undefined;
  private frame: ModFrame;
  private last = -1;

  constructor(readonly source: SwfPlayer, readonly mods: readonly Mod[]) {
    const doc = source.doc;
    const characters: Record<number, DocCharacter> = { ...doc.characters };
    let next = Math.max(65536, ...Object.keys(characters).map(Number)) + 1;
    const define: Define = (c) => {
      const n = { ...c, id: next++ };
      characters[n.id] = n;
      return n;
    };
    const replace: Replace = (id, c) => {
      if (!characters[id]) throw new Error(`replace: the playback has no character ${id}`);
      characters[id] = { ...c, id };
    };
    // the mods see the characters of the movie and of all mods (the record fills while they load) and the movie stage
    const shared: SwfDoc = { ...doc, characters };
    let box: Box = doc.stage;
    let clip: Box | undefined;
    let views: ((tick: number) => Box) | undefined;
    const edits: FrameEdit[] = [];
    for (const m of mods) {
      if (m.stage) { box = m.stage; clip = m.clip; }
      if (m.view) views = m.view;
      if (m.load) edits.push(m.load(define, shared, replace));
    }
    super({ ...shared, stage: clip ?? box }, source.from, source.to, source.symbol);
    this.box = box;
    this.edits = edits;
    if (mods.some((m) => m.pen === 'exact')) this.pen = 'exact';
    this.views = views;
    this.frame = new ModFrame(source.at(0));
  }

  /** The display list at `tick` with the edits of the mods. Shared: do not change it. */
  override at(tick: number): Instance {
    const t = Math.max(0, Math.floor(tick));
    if (t === this.last) return this.frame.root;
    this.frame.reset(this.source.at(t));
    for (const e of this.edits) e(t, this.frame);
    this.last = t;
    return this.frame.root;
  }

  /** The edits of a mod changed (a click on a surprise of the movie): the next `at` makes its display list again. */
  refresh() {
    this.last = -1;
  }

  /** The part of `box` that tick `tick` shows (twips). */
  view(tick: number): Box {
    return this.views ? this.views(Math.max(0, Math.floor(tick))) : this.box;
  }
}

/** A playback of the frames to play (`clipPlayback`) with mods, in order. */
export interface ModPlayback extends ClipPlayback { player: ModPlayer }

export function modPlayback(doc: SwfDoc, mods: readonly Mod[]): ModPlayback {
  const pb = clipPlayback(doc);
  return { ...pb, player: new ModPlayer(pb.player, mods) };
}

// text in a font of a mod (tools/fonts/font.ts makes such fonts from TrueType and OpenType files)

/** The way `text` sets a text. `size`: the em in stage px. `leading`: the distance of two baselines in stage px
 *  (default 1.2 em). `colors`: a colour for each line (the last one goes on for the lines after it), in place of
 *  `color`. */
export interface TextStyle {
  size: number;
  color: Rgba;
  colors?: readonly Rgba[];
  align?: 'left' | 'center' | 'right';
  leading?: number;
}

const glyphIndex = new WeakMap<Font, Map<number, number>>();
const glyphBox = new WeakMap<Font, (Rect | null)[]>();

/** The glyph of code point `code` in `font`. Throws when the font has no such glyph. */
export function glyphOf(font: Font, code: number): number {
  let m = glyphIndex.get(font);
  if (!m) {
    m = new Map(font.codes.map((c, i) => [c, i]));
    glyphIndex.set(font, m);
  }
  const g = m.get(code);
  if (g === undefined) throw new Error(`font ${font.name}: no glyph for ${JSON.stringify(String.fromCodePoint(code))}`);
  return g;
}

/** The box of glyph `g` (glyph units, with the curve controls), or null for an empty glyph. */
function boxOf(font: Font, g: number): Rect | null {
  let boxes = glyphBox.get(font);
  if (!boxes) {
    boxes = font.glyphs.map((d) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < d.length;) {
        const n = d[k] === 2 ? 2 : 1;
        for (let j = 0; j < n; j++) {
          const x = d[k + 1 + j * 2]!, y = d[k + 2 + j * 2]!;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        k += 1 + n * 2;
      }
      return x0 <= x1 ? { xmin: x0, xmax: x1, ymin: y0, ymax: y1 } : null;
    });
    glyphBox.set(font, boxes);
  }
  return boxes[g] ?? null;
}

/** The advances of the glyphs of `line` in twips at em `height` (twips). */
function advances(line: string, font: Font, height: number): [number, number][] {
  if (!font.advances) throw new Error(`font ${font.name} has no advances`);
  const out: [number, number][] = [];
  for (const ch of line) {
    const g = glyphOf(font, ch.codePointAt(0)!);
    out.push([g, Math.round((font.advances[g]! * height) / font.em)]);
  }
  return out;
}

/** The width of `line` in stage px at em `size` px. */
export function textWidth(line: string, font: Font, size: number): number {
  let w = 0;
  for (const [, a] of advances(line, font, size * 20)) w += a;
  return w / 20;
}

/**
 * A static text of `str` (lines split at `\n`) in `font` (a character of the document: its id is set), with the
 * first baseline at `y` and the lines placed at `x` by `style.align`, in stage px. Define it before use.
 */
export function text(str: string, font: Font, x: number, y: number, style: TextStyle): StaticText {
  const h = Math.round(style.size * 20), lead = (style.leading ?? style.size * 1.2) * 20;
  const runs: TextRun[] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  str.split('\n').forEach((line, i) => {
    const glyphs = advances(line, font, h);
    const w = glyphs.reduce((s, [, a]) => s + a, 0);
    const rx = Math.round(x * 20 - (style.align === 'center' ? w / 2 : style.align === 'right' ? w : 0));
    const ry = Math.round(y * 20 + i * lead);
    const color = style.colors?.[Math.min(i, style.colors.length - 1)] ?? style.color;
    runs.push({ font: font.id, color, height: h, x: rx, y: ry, glyphs });
    let gx = rx;
    for (const [g, a] of glyphs) {
      const b = boxOf(font, g);
      if (b) {
        const s = h / font.em;
        x0 = Math.min(x0, gx + b.xmin * s); x1 = Math.max(x1, gx + b.xmax * s);
        y0 = Math.min(y0, ry + b.ymin * s); y1 = Math.max(y1, ry + b.ymax * s);
      }
      gx += a;
    }
  });
  const bounds = x0 <= x1 ? { xmin: Math.floor(x0), xmax: Math.ceil(x1), ymin: Math.floor(y0), ymax: Math.ceil(y1) } : { xmin: 0, xmax: 0, ymin: 0, ymax: 0 };
  return { kind: 'text', id: 0, bounds, matrix: IDENTITY, runs };
}
