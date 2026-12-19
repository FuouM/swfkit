// The display list of a movie at a tick as rows, without a browser. It steps the same timeline player as the renderers
// (swfkit/play), so an agent can name the parts of a frame (a depth path such as root/12/3, the character, its box on
// the output frame, its colours or its text).
import type { Matrix, Rgba } from '../format/doc';
import { frameAt, type ClipPlayback, type Instance } from '../play';
import { bounds, fitView, mul } from '../geom';

export interface ProbeRow {
  /** 0-based root frame. */
  frame: number;
  /** Depths from the root: `root/12/3`. */
  path: string;
  char: number;
  kind: string;
  /** The instance name of the place tag (Flash writes `instanceN` or `__idN_` for unnamed ones). */
  name?: string;
  /** The symbol's name in `names`. */
  symbol?: string;
  /** The AS3 class of the character, when it has one. */
  class?: string;
  /** Sprites: the 0-based frame shown, and whether it plays. */
  at?: number;
  playing?: boolean;
  /** Output frame px: x, y, width, height. */
  box?: [number, number, number, number];
  /** This object masks the depths above it up to this depth. */
  mask?: number;
  /** Morph ratio 0..1. */
  ratio?: number;
  alpha?: number;
  tinted?: boolean;
  filters?: string[];
  blend?: string;
  /** Shapes: the solid fill colours (#rrggbb or #rrggbbaa). Text: the colour of each run. */
  colors?: string[];
  /** Static text: the characters, from the glyph codes of its fonts. */
  text?: string;
}

const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}${c[3] < 255 ? Math.round(c[3]).toString(16).padStart(2, '0') : ''}`;

/**
 * The rows of the display list of `pb` at time `t` s of the playback (`frameAt` of the movie frame rate; 0 is the first
 * frame to play), with the stage fit centred in a `width` x `height` output frame. `names` gives symbol names by
 * character id. `maxDepth` limits how deep sprites are opened (1 = root children).
 */
export function probeRows(pb: ClipPlayback, t: number, o: { width: number; height: number; names: Map<number, string>; maxDepth: number }): ProbeRow[] {
  const player = pb.player, doc = player.doc;
  const root = player.at(pb.offset + frameAt(t, doc.fps));
  const view = fitView(doc.stage, o.width, o.height);
  const s = view.a;
  const rows: ProbeRow[] = [];
  const walk = (inst: Instance, m: Matrix, at: string, level: number) => {
    for (const c of [...inst.children.values()].sort((a, b) => a.depth - b.depth)) {
      const cm = mul(m, c.matrix);
      const ch = player.char(c.char);
      const row: ProbeRow = { frame: root.frame, path: `${at}/${c.depth}`, char: c.char, kind: ch?.kind ?? 'missing' };
      if (c.name) row.name = c.name;
      const sym = o.names.get(c.char);
      if (sym) row.symbol = sym;
      const cls = doc.symbols[c.char];
      if (cls) row.class = cls;
      if (ch?.kind === 'sprite') { row.at = c.frame; row.playing = c.playing; }
      const b = bounds(player, c.char, c, cm, s * 20);
      if (b) row.box = [Math.round(b.xmin), Math.round(b.ymin), Math.round(b.xmax - b.xmin), Math.round(b.ymax - b.ymin)];
      if (c.clip !== undefined) row.mask = c.clip;
      if (ch?.kind === 'morph') row.ratio = Number((c.ratio / 65535).toFixed(3));
      if (c.cx) {
        if (c.cx.am !== 1 || c.cx.aa) row.alpha = Number(Math.min(1, Math.max(0, c.cx.am + c.cx.aa / 255)).toFixed(3));
        if (c.cx.rm !== 1 || c.cx.gm !== 1 || c.cx.bm !== 1 || c.cx.ra || c.cx.ga || c.cx.ba) row.tinted = true;
      }
      if (c.filters?.length) row.filters = c.filters.map((f) => f.type);
      if (c.blend && c.blend !== 'normal') row.blend = c.blend;
      if (ch?.kind === 'shape') row.colors = [...new Set(ch.fills.flatMap((f) => (f.type === 'solid' ? [hex(f.color)] : [])))].slice(0, 6);
      if (ch?.kind === 'text') {
        row.colors = [...new Set(ch.runs.map((r) => hex(r.color)))];
        row.text = ch.runs.map((r) => {
          const font = player.char(r.font);
          return font?.kind === 'font' ? r.glyphs.map(([g]) => String.fromCodePoint(font.codes[g] ?? 0x3f)).join('') : '';
        }).join(' ');
      }
      if (ch?.kind === 'edittext') row.text = ch.text;
      rows.push(row);
      if (ch?.kind === 'sprite' && level + 1 < o.maxDepth) walk(c, cm, row.path, level + 1);
    }
  };
  walk(root, view, 'root', 0);
  return rows;
}
