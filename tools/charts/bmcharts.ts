// A test chart for blend modes. bun tools/charts/bmcharts.ts
// Writes bmchart.swf: one frame of tiles 64 x 64 px, drawn 1:1, not smooth. Each tile: the
// background bitmap (grey d = x * 4, opaque) and over it the source bitmap (grey s = y * 4) placed with a blend mode.
// Tile k: column k % 6, row k / 6, at x = 8 + 72 col, y = 8 + 72 row. bmchart.json lists the tiles: mode, variant.
// Variants: 0 opaque source; 1 source bitmap with alpha 160; 2 opaque source with a colour transform alpha 128/256.
import { out } from './out';
import { Movie, type Path } from './swfw';

const PX = 20, N = 64;
const ramp = (alpha: number, vertical: boolean) => {
  const b = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = (vertical ? y : x) * 4;
    b.set([v, v, v, alpha], (y * N + x) * 4);
  }
  return b;
};
// SWF blend mode numbers
const MODES: Record<string, number> = { multiply: 3, screen: 4, lighten: 5, darken: 6, difference: 7, add: 8, subtract: 9, invert: 10, overlay: 13, hardlight: 14 };
const tiles: { mode: string; variant: number }[] = [];
for (const mode of Object.keys(MODES)) for (const variant of [0, 1, 2]) tiles.push({ mode, variant });
const cols = 6, rows = Math.ceil(tiles.length / cols);
const m = new Movie(8 + 72 * cols, 8 + 72 * rows, 12, [128, 128, 128]);
const box: Path = { fill: 1, line: 0, from: [0, 0], pts: [[N * PX, 0], [N * PX, N * PX], [0, N * PX], [0, 0]] };
const art = (rgba: Uint8Array) => m.shape({ fills: [{ bitmap: m.bitmap(N, N, rgba), m: { sx: PX, sy: PX, tx: 0, ty: 0 }, repeat: false, smooth: false }], lines: [], paths: [box] });
const bg = art(ramp(255, false)), src = art(ramp(255, true)), srcA = art(ramp(160, true));
const places: { id: number; m: { tx: number; ty: number }; blend?: number; cx?: number[] }[] = [];
tiles.forEach((t, k) => {
  const at = { tx: (8 + 72 * (k % cols)) * PX, ty: (8 + 72 * Math.floor(k / cols)) * PX };
  places.push({ id: bg, m: at });
  places.push({ id: t.variant === 1 ? srcA : src, m: at, blend: MODES[t.mode], ...(t.variant === 2 ? { cx: [256, 256, 256, 128, 0, 0, 0, 0] } : {}) });
});
m.frame(m.sprite(places));
await Bun.write(out('bmchart.swf'), m.bytes());
await Bun.write(out('bmchart.json'), JSON.stringify({ tiles, cols }));
console.log(`bmchart.swf: ${tiles.length} tiles`);
