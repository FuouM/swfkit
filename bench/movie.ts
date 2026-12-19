// The synthetic movie of the benches: a busy frame with the features of an IOSYS-style MV. A radial-gradient backdrop,
// a mask, 40 clips of a spinning star (every fourth with a glow, every eighth with a drop shadow), a morph shape and
// outlines.
import type { DocCharacter, Frame, PathData, PlaceOp, SwfDoc } from '../src/format/doc';

const R = 1200;

/** A closed polygon path of `n` points on a circle of radius `r` (twips), with every other point at `inner` * r. */
export function star(n: number, r: number, inner: number): PathData {
  const p: PathData = [];
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2, rr = k % 2 ? r * inner : r;
    p.push(k ? 1 : 0, Math.round(Math.cos(a) * rr), Math.round(Math.sin(a) * rr));
  }
  return p;
}

/** A circle of quadratic curves (8 segments). */
export function circle(r: number): PathData {
  const p: PathData = [0, r, 0];
  for (let k = 1; k <= 8; k++) {
    const a0 = ((k - 0.5) / 8) * Math.PI * 2, a1 = (k / 8) * Math.PI * 2, rc = r / Math.cos(Math.PI / 8);
    p.push(2, Math.round(Math.cos(a0) * rc), Math.round(Math.sin(a0) * rc), Math.round(Math.cos(a1) * r), Math.round(Math.sin(a1) * r));
  }
  return p;
}

/** The synthetic movie: 600 frames at 30 fps on a 512x384 stage. */
export function benchMovie(): SwfDoc {
  const bounds = { xmin: -R, xmax: R, ymin: -R, ymax: R };
  const chars: Record<number, DocCharacter> = {
    1: {
      kind: 'shape', id: 1, bounds: { xmin: 0, xmax: 10240, ymin: 0, ymax: 7680 },
      fills: [{ type: 'radial', matrix: { a: 0.5, b: 0, c: 0, d: 0.4, tx: 5120, ty: 3840 }, spread: 'pad', linearRgb: false, stops: [{ ratio: 0, color: [255, 255, 255, 255] }, { ratio: 255, color: [40, 90, 230, 255] }] }],
      lines: [],
      paths: [{ kind: 'fill', style: 0, path: [0, 0, 0, 1, 10240, 0, 1, 10240, 7680, 1, 0, 7680, 1, 0, 0] }],
    },
    2: {
      kind: 'shape', id: 2, bounds,
      fills: [{ type: 'solid', color: [255, 220, 40, 255] }],
      lines: [{ width: 60, color: [30, 30, 60, 255], startCap: 'round', endCap: 'round', join: 'round', miter: 3, noHScale: false, noVScale: false, pixelHinting: false, noClose: false }],
      paths: [{ kind: 'fill', style: 0, path: star(10, R, 0.45) }, { kind: 'line', style: 0, path: star(10, R, 0.45) }],
    },
    3: {
      kind: 'morph', id: 3, startBounds: bounds, endBounds: bounds,
      fills: [{ start: { type: 'solid', color: [230, 40, 60, 255] }, end: { type: 'solid', color: [40, 200, 120, 255] } }],
      lines: [],
      paths: [{ kind: 'fill', style: 0, path: circle(R), end: circle(R / 2) }],
    },
    4: { kind: 'shape', id: 4, bounds: { xmin: -4000, xmax: 4000, ymin: -4000, ymax: 4000 }, fills: [{ type: 'solid', color: [0, 0, 0, 255] }], lines: [], paths: [{ kind: 'fill', style: 0, path: circle(4000) }] },
    10: {
      kind: 'sprite', id: 10,
      timeline: {
        frames: Array.from({ length: 12 }, (_, f): Frame => ({
          ops: [f === 0
            ? { op: 'place', depth: 1, move: false, char: 2, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } }
            : { op: 'place', depth: 1, move: true, matrix: { a: Math.cos(f / 2), b: Math.sin(f / 2), c: -Math.sin(f / 2), d: Math.cos(f / 2), tx: 0, ty: 0 } }],
        })),
      },
    },
  };
  const frames: Frame[] = [];
  for (let f = 0; f < 600; f++) {
    const ops: PlaceOp[] = [];
    if (f === 0) {
      ops.push({ op: 'place', depth: 1, move: false, char: 1 });
      ops.push({ op: 'place', depth: 2, move: false, char: 4, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 5120, ty: 3840 }, clip: 45 });
      for (let k = 0; k < 40; k++) {
        const filters: PlaceOp['filters'] = k % 8 === 0
          ? [{ type: 'dropShadow', color: [0, 0, 0, 160], blurX: 6, blurY: 6, angle: 45, distance: 5, strength: 1, inner: false, knockout: false, hideObject: false, passes: 1 }]
          : k % 4 === 0 ? [{ type: 'glow', color: [255, 255, 255, 255], blurX: 10, blurY: 10, strength: 2, inner: false, knockout: false, passes: 1 }] : undefined;
        ops.push({ op: 'place', depth: 3 + k, move: false, char: 10, matrix: { a: 0.6, b: 0, c: 0, d: 0.6, tx: 800 + (k % 8) * 1200, ty: 900 + Math.floor(k / 8) * 1400 }, ...(filters ? { filters } : {}) });
      }
      ops.push({ op: 'place', depth: 50, move: false, char: 3, ratio: 0, matrix: { a: 1, b: 0, c: 0, d: 1, tx: 5120, ty: 3840 } });
    } else ops.push({ op: 'place', depth: 50, move: true, ratio: Math.round(32767.5 + 32767.5 * Math.sin(f / 10)) });
    frames.push({ ops });
  }
  return {
    v: 1, source: { file: 'bench', sha256: '' }, swfVersion: 10, stage: { x: 0, y: 0, width: 10240, height: 7680 }, fps: 30,
    frameCount: 600, background: [255, 255, 255, 255], characters: chars, root: { frames }, scripts: {}, symbols: {}, skipped: {}, warnings: [],
  };
}
