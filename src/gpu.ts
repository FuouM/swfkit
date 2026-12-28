// Draws the display list of a SwfPlayer on the GPU as Flash Player draws it. This is the renderer that swfkit measures
// against the frames of Flash Player (`swfkit/node/oracle`, `swfkit/parity`). docs/RENDERING.md has the rules. draw.ts
// is the Canvas2D renderer: a CPU copy of this walk with the same byte rules (src/soft.ts). One frame:
//   begin  clears the composition target (SS x SS samples per device px, premultiplied sRGB bytes)
//   draw   the movie at a tick (stage colour, stage clip), or drawList: any display list (a scene's library layers)
//   end    takes the mean of the samples of each px in bytes and writes it into the scene's target in linear colour
// The targets hold the sample grid of Flash Player (SS x SS samples per device px). A fill covers the samples that
// Flash Player covers (scan.ts, rectangles of samples). An opaque solid fill joins the open run. The rectangles of a
// fill do not overlap, so any other fill paints its rectangles at once. A large fill first finds its paint once for
// each device px in a px target. A line sets stencil bit BIT with its rectangles (overlaps count once), then a cover
// over their box paints where the bit is set and clears the bit. The low 7 stencil bits count the open masks: a mask
// adds 1 inside its fills, and every paint tests for the current count.
// A run holds consecutive opaque solid fills and lines: rectangles with a colour each, one draw call, no blending.
// A paint with alpha composites in bytes as Flash Player does: the cover reads a copy of the target under its box
// and writes the result (FRAG_FLATB, FRAG_PAINT `bytes`). A bitmap or a gradient takes one colour for each device px.
// A group (an object with filters, a blend mode or a cached bitmap that changed in parts) draws into a target of its
// own, runs its filters (gpufilter.ts), then composites in bytes with its colour transform and blend mode. Group
// targets are larger than the frame by a margin on each side (`gm`), so the blur of an object at the frame edge is
// right. An object under a 3D motion tween draws flat into a picture of bytes and maps it through its homography
// (WARP_FRAG), as Flash Player maps the bitmap of a 3D object.
// Draws queue into one three.js scene per target and render in order on a flush: a group, a byte cover over
// px that a queued draw writes, or the end.
import * as THREE from 'three';
import type { ColorTransform, Csm, DocVideo, EditText, FillStyle, LineStyle, Matrix, MorphShape, PathData, Rect, Rgba, Shape, StaticText, SwfDoc, Timeline } from './format/doc';
import { blendFactors, byteTexture, dropComp, dropRects, FSPass, makeDraw, nearest, Pool, QUAD, rectGeometry, RunBuffer, setMatrix, stencil, takeComp, target, upload, warmTarget, type Draw } from './gl';
import { IDENTITY } from './format/reader';
import { SPREADS } from './format/shape';
import {
  ADD, BLEND_MODE, COMP_COPY_FRAG, COPY_AREA_FRAG, FRAG_COMP, FRAG_FLAT, FRAG_FLATB, FRAG_NONE, FRAG_PAINT, FRAG_RUN, FRAG_SAMPLES,
  FRAG_PXPAINT, OUT_FRAG, VERT_BOX, VERT_RECT, VERT_RUN, VERT_WARP, WARP_FRAG,
} from './glsl';
import type { Instance, SwfPlayer } from './play';
import { ModPlayer } from './mod';
import type { SwfMedia } from './library';
import { bitmapMix, bitmapPlace, bitmapRim } from './bitmap';
import { bounds, box, cacheSnap, cxColor, cxMul, cxPath, fadeOf, filterPad, FLASH_GRID as SS, flatBounds, gridMatrix, homBox, homInverse, homMul, homScale, homVisible, invert, isIdentityCx, mul } from './geom';
import { GroupFilters } from './gpufilter';
import { Textures } from './gputex';
import { RCPPS } from './rcpps';
import { focalPoint, GRADIENT_HALF, gradientMatrix, plainRadial, solidColor } from './gradient';
import { scanFill, type ScanFill } from './scan';
import type { ScanJob, ScanPool } from './scanpool';
import { SpanRuns } from './spans';
import { lineWidth, penWidth, Stroker } from './stroker';
import { origin, SaffronCache, saffronDraws, type SaffronBitmap } from './saffron';
import {
  eachGlyph, eachMaskFill, eachPath, editLines, endOf, filtersReach, paintOpaque, pxBox, rectPath, scaled, shapeRatio, tablePaths, textOrigin, type Box,
} from './walk';

/** The box (samples) from which a fill finds the colour of its paint once for each device px (`pxPaint`). A smaller
 *  fill saves less than the extra pass costs. */
const PX_PAINT_MIN = 65536;
/** The stencil bit of a fill or line coverage. The bits below it count the open masks. */
const BIT = 0x80;
const LEVELS = 0x7f;

/** Texels at most in the flat picture of a perspective group. */
const FLAT_PX = 4096 * 4096;
/** Texels at most in the flat picture of a `sharp` perspective group, and the margin (samples) round the frame of the
 *  part of it that the picture holds. */
const SHARP_PX = 8192 * 8192;
const SHARP_PAD = 8 * SS;
/** The largest margin of a group target on each side, in px. A host that sizes the frame to the WebGL limit leaves
 *  room for it. */
export const GROUP_MARGIN = 128;
/** The margin of the group targets grows in steps of this many samples, up to GM_MAX. A filter that reaches further
 *  than GM_MAX is cut there. */
const GM_STEP = 16 * SS;
const GM_MAX = GROUP_MARGIN * SS;

/** A paint of a cover: a fill style, or a texture of straight-alpha texels (`matrix` maps its px to local units). */
type Paint = FillStyle | { type: 'texture'; tex: THREE.Texture; w: number; h: number; matrix: Matrix; smooth: boolean };
type BitmapPaint = Extract<Paint, { type: 'bitmap' | 'texture' }>;
type GradientPaint = Exclude<Paint, { type: 'solid' | 'bitmap' | 'texture' }>;

/** The matrix that maps the unit square onto box `b` grown by `g` on each side. */
const boxMatrix = (b: Box, g = 0): Matrix => ({ a: b[2] - b[0] + 2 * g, b: 0, c: 0, d: b[3] - b[1] + 2 * g, tx: b[0] - g, ty: b[1] - g });

/** The box of the unit square under `m`. */
const matrixBox = (m: Matrix): Box => [
  m.tx + Math.min(0, m.a, m.c, m.a + m.c), m.ty + Math.min(0, m.b, m.d, m.b + m.d),
  m.tx + Math.max(0, m.a, m.c, m.a + m.c), m.ty + Math.max(0, m.b, m.d, m.b + m.d),
];

/** `m` with its translation in whole samples (the matrices here are in samples). */
const onGrid = (m: Matrix): Matrix => gridMatrix(m, 1);

/** `v` modulo `n`, from 0 up to `n` for a `v` below 0 too. */
const mod = (v: number, n: number): number => ((v % n) + n) % n;

/** The key of a frame for the span runs found ahead: its tick, view and px. */
const runsKey = (tick: number, v: Matrix, px: number) => `${tick}|${v.a}|${v.b}|${v.c}|${v.d}|${v.tx}|${v.ty}|${px}`;

/** A scan with no samples (a fill that `prepareRuns` did not find in the cache). */
const NO_SCAN: Scan = { s: { rects: new Float32Array(0), box: [0, 0, 0, 0], lo: -Infinity, hi: Infinity }, geo: null, used: 0, drawn: -2 };

/** A fill path whose covered samples are known (scan.ts). `geo`: its rectangles as a geometry, made when a stencil
 *  draw needs it. `used`: the frame that last drew it, or the frame planned to draw it (`prefetch`). `drawn`: the frame
 *  that last drew it as an opaque solid fill. */
type Scan = { s: ScanFill; geo: THREE.InstancedBufferGeometry | null; used: number; drawn: number };

/** The scans of the paths of one shape or font under one linear matrix and morph ratio (a set of lines: at one place in
 *  a px too), so a frame looks up one key for a shape, not one for each of its paths. `of`: by path (or glyph) times 2,
 *  plus 1 for an odd x translation. */
type ScanSet = { key: string; of: (Scan | undefined)[] };

/** The set that a name and a matrix gave last (`setOf`): the parts of its key. */
type LastSet = { name: string; a: number; b: number; c: number; d: number; r: number; x: number; y: number; px: number; set: ScanSet };

/** The rectangles that the cache of covered samples keeps (16 bytes each). Past it the least recently used go. */
const SCAN_BUDGET = 1 << 24;
/** The numbers of a path (path data) below which `prefetch` leaves its scan to the frame. */
const MIN_PREFETCH = 48;

/** A text bitmap of saffron.ts with its textures: `tex` the premultiplied colour, `density` the density of each
 *  channel. */
type SaffronTex = { b: SaffronBitmap; tex: THREE.DataTexture; density: THREE.DataTexture };

function setCx(u: Record<string, THREE.IUniform>, cx: ColorTransform | undefined) {
  (u.cxM!.value as THREE.Vector4).set(cx?.rm ?? 1, cx?.gm ?? 1, cx?.bm ?? 1, cx?.am ?? 1);
  (u.cxA!.value as THREE.Vector4).set((cx?.ra ?? 0) / 255, (cx?.ga ?? 0) / 255, (cx?.ba ?? 0) / 255, (cx?.aa ?? 0) / 255);
}

/** rcpps.ts as the vec4 array of the CX shader code. */
const RCPPS_V4 = Array.from({ length: 64 }, (_, i) => new THREE.Vector4(RCPPS[4 * i], RCPPS[4 * i + 1], RCPPS[4 * i + 2], RCPPS[4 * i + 3]));

/** The most rectangles of the runs of one flush. When more come, the runs so far draw first: a new buffer of millions
 *  of rectangles stalls its frame (measured: about 16 ms), one of this size does not. */
const RUN_MAX = 1 << 16;
/** The sizes (rectangles) of the buffers of runs. The runs of a flush share the smallest that holds them: a buffer of
 *  its own of RUN_MAX for each run made more than 100 MB of buffers in a frame of many runs (measured: 260 to 600 ms,
 *  chirumiru wide at tick 815), and an upload for each run took 5 ms a frame in Firefox. */
const RUN_SIZES = [256, 4096, RUN_MAX] as const;
/** The rectangles of an opaque solid fill from which it draws its cached geometry (`solidFill`), not the open run
 *  (measured: 64 costs more than 256, 256 and 1024 are equal). */
const OWN_DRAW = 256;

/** True when the movie can draw a group: an object with filters, a blend mode or a cached bitmap, or a motion tween
 *  (filters, 3D). */
function groupsIn(doc: SwfDoc): boolean {
  if (doc.motions && Object.keys(doc.motions).length) return true;
  const places = (t: Timeline) => t.frames.some((f) => f.ops.some((o) => o.op === 'place' && (!!o.filters?.length || (!!o.blend && o.blend !== 'normal') || !!o.cache)));
  if (places(doc.root)) return true;
  return Object.values(doc.characters).some((c) =>
    c.kind === 'sprite' ? places(c.timeline) : c.kind === 'button' && c.records.some((r) => !!r.filters?.length || (!!r.blend && r.blend !== 'normal')));
}

/** The uniforms of FRAG_PAINT for paint `kind`. */
function paintUniforms(kind: number): Record<string, THREE.IUniform> {
  return {
    margin: { value: 0 },
    kind: { value: kind }, color: { value: new THREE.Vector4() }, inv: { value: new THREE.Matrix3() }, tex: { value: null }, tex2: { value: null },
    spread: { value: 0 }, focal: { value: 0 }, texSize: { value: new THREE.Vector2(1, 1) }, repeat: { value: false }, edge: { value: false }, pm: { value: false }, mixing: { value: 0 },
    smoothing: { value: false }, cxM: { value: new THREE.Vector4(1, 1, 1, 1) }, cxA: { value: new THREE.Vector4() }, origin: { value: new THREE.Vector2() },
    bytes: { value: false }, dst: { value: null }, shift: { value: 0 }, fade: { value: 0 }, cxf: { value: 0 }, rcpps: { value: RCPPS_V4 },
    steps: { value: new THREE.Vector4() }, start: { value: new THREE.Vector2() }, rim: { value: 0 }, runs: { value: null }, useRuns: { value: false },
    // the draws of one shader text share one program: each sets every uniform
    pxPass: { value: false },
  };
}

/** A cover that blends in bytes over a copy of the target: the shader writes the result, the GPU blend keeps none of
 *  the target. */
function byteDraw(vert: string, frag: string, uniforms: Record<string, THREE.IUniform>): Draw {
  const d = makeDraw(vert, frag, uniforms, true);
  blendFactors(d.mat, THREE.ZeroFactor);
  return d;
}

export class SwfGpuRenderer {
  /** The composition target (SS x SS samples per device px, premultiplied sRGB bytes). Shared with the other
   *  renderers of this size: it holds this renderer's picture only between `begin` and `end`. */
  readonly comp: THREE.WebGLRenderTarget;
  private textures: Textures;
  private edits = new Map<number, { key: string; cv: HTMLCanvasElement; tex: THREE.CanvasTexture }>();
  /** The covered samples of fill paths (scan.ts) by name of the shape, linear matrix and ratio, and those of lines
   *  (stroker.ts) by `L`, name, linear matrix, ratio, place in a px and px (`stroke`). */
  private scans = new Map<string, ScanSet>();
  /** Colourless stencil draws of the rectangles of a fill. */
  private fillMarks = new Pool(() => makeDraw(VERT_RECT, FRAG_NONE, {}, false));
  /** Text bitmaps of advanced anti-aliased text (saffron.ts), each with its textures. */
  private saffrons: SaffronCache<SaffronTex>;
  /** Draw advanced anti-aliased text as the Flash Player plugin draws it on an LCD screen (colour fringes): for a
   *  comparison with the frames of the oracle (`swfkit/node/oracle`). Off: grey coverage, the same on every screen. */
  lcdText = false;
  private groups: THREE.WebGLRenderTarget[] = [];
  private temps: THREE.WebGLRenderTarget[] = [];
  /** Plain targets of the group size in px: the filter passes (gpufilter.ts). */
  private pxTemps: THREE.WebGLRenderTarget[] = [];
  /** Colourless stencil draws over a box: mask covers, mask pops. */
  private boxes = new Pool(() => makeDraw(VERT_BOX, FRAG_NONE, { margin: { value: SS } }, false));
  /** Colourless stencil draws of the rectangles of a line. Each draw owns its growing geometry. */
  private lines = new Pool(() => {
    const d = makeDraw(VERT_RECT, FRAG_NONE, {}, false);
    d.mesh.geometry = new THREE.BufferGeometry();
    stencil(d.mat, THREE.AlwaysStencilFunc, BIT, 0xff, BIT, THREE.KeepStencilOp, THREE.ReplaceStencilOp);
    return d;
  }, true);
  private stroker: Stroker;
  private paints = new Pool(() => makeDraw(VERT_BOX, FRAG_PAINT, paintUniforms(0), true));
  /** Covers of a paint with alpha, blended in bytes over a copy of the target (`paintBox`). */
  private paintsB = new Pool(() => byteDraw(VERT_BOX, FRAG_PAINT, { ...paintUniforms(0), bytes: { value: true } }));
  /** Covers in one solid colour with alpha (`flat`). */
  private flats = new Pool(() => makeDraw(VERT_BOX, FRAG_FLAT, { margin: { value: SS }, color: { value: new THREE.Vector4() } }, true));
  /** Covers of text (FRAG_PAINT kind 5), blended in bytes with the alpha of each channel over a copy of the target. */
  private fringes = new Pool(() => byteDraw(VERT_BOX, FRAG_PAINT, { ...paintUniforms(5), bytes: { value: true } }));
  private comps = new Pool(() => makeDraw(VERT_BOX, FRAG_COMP, {
    margin: { value: 0 },
    src: { value: null }, srcDiv: { value: 1 }, dst: { value: null }, mode: { value: 0 }, cx: { value: false }, fade: { value: 0 }, shift: { value: 0 },
    cxM: { value: new THREE.Vector4(1, 1, 1, 1) }, cxA: { value: new THREE.Vector4() }, rcpps: { value: RCPPS_V4 },
  }, true));
  /** Covers in one solid colour with alpha, blended in bytes over a copy of the target (`flat`). */
  private flatsB = new Pool(() => byteDraw(VERT_BOX, FRAG_FLATB, { margin: { value: SS }, color: { value: new THREE.Vector4() }, dst: { value: null }, shift: { value: 0 } }));
  /** The paints of the rectangles of a fill (`coverFill`): opaque, in bytes, in one solid colour in bytes. */
  private fillPaints = new Pool(() => makeDraw(VERT_RECT, FRAG_PAINT, paintUniforms(0), true));
  private fillPaintsB = new Pool(() => byteDraw(VERT_RECT, FRAG_PAINT, { ...paintUniforms(0), bytes: { value: true } }));
  private fillFlatsB = new Pool(() => byteDraw(VERT_RECT, FRAG_FLATB, { color: { value: new THREE.Vector4() }, dst: { value: null }, shift: { value: 0 } }));
  /** Opaque solid fills with many rectangles (`solidFill`), written without blending as the run writes them. */
  private fillSolids = new Pool(() => {
    const d = makeDraw(VERT_RECT, FRAG_FLAT, { color: { value: new THREE.Vector4() } }, true);
    d.mat.blending = THREE.NoBlending;
    return d;
  });
  /** The paint of a large fill, one texel for each device px, into a px target (`pxPaint`). */
  private pxPaints = new Pool(() => {
    const d = makeDraw(VERT_BOX, FRAG_PAINT, { ...paintUniforms(0), margin: { value: SS }, pxPass: { value: true } }, true);
    d.mat.stencilWrite = false;
    d.mat.blending = THREE.NoBlending;
    return d;
  });
  /** The rectangles of a fill in the paint of its px target: opaque, in bytes. */
  private pxCovers = new Pool(() => makeDraw(VERT_RECT, FRAG_PXPAINT, { px: { value: null }, dst: { value: null }, shift: { value: 0 }, bytes: { value: false } }, true));
  private pxCoversB = new Pool(() => byteDraw(VERT_RECT, FRAG_PXPAINT, { px: { value: null }, dst: { value: null }, shift: { value: 0 }, bytes: { value: true } }));
  private flatArea = new THREE.Vector4();
  /** The warped tiles of flat groups: the px of `warpPass` under the tile (no stencil: they draw into a plain
   *  target). */
  private warps = new Pool(() => {
    const d = makeDraw(VERT_WARP, FRAG_SAMPLES, { hom: { value: new THREE.Matrix3() }, size: { value: new THREE.Vector2() }, shift: { value: 0 }, src: { value: null } }, true);
    d.mat.stencilWrite = false;
    return d;
  });
  /** Draws of the runs: opaque solid fills and lines, written without blending (see the header). */
  private runDraws = new Pool(() => {
    const d = makeDraw(VERT_RUN, FRAG_RUN, {}, true);
    d.mat.blending = THREE.NoBlending;
    return d;
  });
  /** The buffers of the runs, one of each size of RUN_SIZES (made at its first use). */
  private runBuffers: (RunBuffer | undefined)[] = [];
  private pools = [
    this.fillMarks, this.boxes, this.lines, this.paints, this.paintsB, this.flats, this.flatsB, this.fillPaints, this.fillPaintsB, this.fillFlatsB, this.fillSolids,
    this.pxPaints, this.pxCovers, this.pxCoversB,
    this.fringes, this.comps, this.warps, this.runDraws,
  ];
  /** The rectangles of the runs queued since the last `sendRuns`, one run after the other: x0, y0, x1, y1 in target
   *  samples, and their colours (r, g, b, a bytes, one word each: WebGL hosts are little endian). `rn`: their count (at
   *  most RUN_MAX). `r0`: the first of the open run (`rn`: no run is open). */
  private runPos = new Float32Array(4 * RUN_MAX);
  private runCol = new Uint32Array(RUN_MAX);
  private rn = 0;
  private r0 = 0;
  /** The queued runs: draw, first rectangle, count. */
  private queuedRuns: { d: Draw; from: number; n: number }[] = [];
  private list: THREE.Object3D[] = [];
  private batch = new THREE.Scene();
  private cam: THREE.OrthographicCamera;
  /** The camera of the group targets: the frame and the margin. */
  private gcam: THREE.OrthographicCamera;
  private target: THREE.WebGLRenderTarget;
  /** The margin of the group and filter targets on each side (samples, whole px). */
  private gm = 0;
  /** The margin that the group and filter targets have room for (at least `gm`). A target draws only in its part of
   *  margin `gm` (its viewport). */
  private am = 0;
  /** The whole device px origin of the bitmap that text draws into now (a group target: its box), for `origin`.
   *  null: the stage. Text in a group bitmap has no LCD colour fringes: Flash Player draws it into a bitmap with
   *  alpha, and draws such text grey (measured). */
  private textBase: readonly [number, number] | null = null;
  /** While `drawList` finds the span runs of the frame (spans.ts): the fills and lines go there and draw nothing. */
  private dry: SpanRuns | null = null;
  /** While `prefetch` finds the fills and lines of a tick: the scans to send, by cache key. Nothing draws. */
  private plan: Map<string, { job: ScanJob; get: () => [PathData, PathData?]; set: ScanSet; i: number }> | null = null;
  /** The pool of the last `prefetch`. */
  private pool: ScanPool | null = null;
  /** The span runs of a frame (one byte a px, spans.ts). `useRuns`: the frame being drawn has them in `runs`. Without
   *  them no bitmap fill takes the table path. */
  private runs: THREE.DataTexture | null = null;
  private useRuns = false;
  /** The margin of `target`: 0 for the composition target, `gm` for a group target. */
  private tm = 0;
  /** Open masks in the target. */
  private level = 0;
  /** Targets that perspective groups are filling (temp() never hands them out). */
  private reserved: THREE.Texture[] = [];
  private filters: GroupFilters;
  private copyPass = new FSPass(COPY_AREA_FRAG, { src: { value: null }, shift: { value: 0 } });
  /** The copy of the target under a group, only where the composite reads it (`composite`). */
  private compCopyPass = new FSPass(COMP_COPY_FRAG, {
    src: { value: null }, shift: { value: 0 }, grp: { value: null }, srcDiv: { value: 1 }, mode: { value: 0 }, cx: { value: false }, fade: { value: 0 },
    cxM: { value: new THREE.Vector4(1, 1, 1, 1) }, cxA: { value: new THREE.Vector4() }, rcpps: { value: RCPPS_V4 },
  });
  private outPass = new FSPass(OUT_FRAG, { src: { value: null } });
  /** The colour of each px of a warped tile of a flat group (WARP_FRAG), into a px target. */
  private warpPass = new FSPass(WARP_FRAG, {
    src: { value: null }, inv: { value: new THREE.Matrix3() }, origin: { value: new THREE.Vector2() }, count: { value: new THREE.Vector2() }, tile: { value: new THREE.Vector3() },
  });
  private warpArea = new THREE.Vector4();
  /** All fullscreen passes, to warm and to dispose. */
  private passes: FSPass[];
  private clearColour = new THREE.Color();
  /** The `autoClear` of the caller's renderer, restored by `end`: a frame draws in many render calls into one target. */
  private callerAutoClear = false;

  /** Width and height of the targets in samples. */
  private readonly sw: number;
  private readonly sh: number;

  /** `media`: the decoded bitmaps and video streams of the movie. `w` x `h`: the device px of the frame. */
  constructor(readonly gl: THREE.WebGLRenderer, readonly player: SwfPlayer, readonly media: SwfMedia, readonly w: number, readonly h: number) {
    this.stroker = new Stroker(player.doc.swfVersion);
    const texture = (d: Uint8ClampedArray, w: number, h: number) => byteTexture(new Uint8Array(d.buffer), w, h);
    this.saffrons = new SaffronCache(
      player.doc.swfVersion, (id) => player.font(id),
      (b) => ({ b, tex: texture(b.data, b.w, b.h), density: texture(b.density, b.w, b.h) }), Infinity,
      (e) => { e.tex.dispose(); e.density.dispose(); },
    );
    this.sw = w * SS;
    this.sh = h * SS;
    this.comp = takeComp(gl, this.sw, this.sh);
    this.target = this.comp;
    this.cam = new THREE.OrthographicCamera(0, this.sw, 0, this.sh, -1, 1);
    this.gcam = this.cam;
    this.batch.matrixWorldAutoUpdate = false;
    this.cam.matrixWorldAutoUpdate = false;
    this.textures = new Textures(media);
    this.filters = new GroupFilters(gl, (area, ...keep) => this.temp(area, ...keep), (area, ...keep) => this.pxTemp(area, ...keep));
    this.passes = [...this.filters.passes, this.copyPass, this.compCopyPass, this.outPass, this.warpPass];
  }

  /** Filter kinds the movie used that this renderer leaves out. */
  get unsupported(): string[] { return [...this.filters.failed]; }

  /** Compiles the programs now (at load), so the first frames of playback do not stall. */
  warm() {
    const autoClear = this.gl.autoClear;
    this.gl.autoClear = false;
    this.target = warmTarget();
    const drawn: [Draw, THREE.BufferGeometry][] = [];
    for (const p of this.pools) {
      const d = p.next();
      drawn.push([d, d.mesh.geometry]);
      d.mesh.geometry = QUAD;
      setMatrix(d.mesh, IDENTITY);
      this.pushRaw(d);
    }
    this.flush();
    // the line draws keep their own geometry
    for (const [d, g] of drawn) d.mesh.geometry = g;
    this.target = this.comp;
    for (const p of this.passes) p.warm(this.gl);
    this.warmTargets();
    this.gl.autoClear = autoClear;
  }

  /** Makes and clears the targets that the frames take later. The first draw into a new target of this size costs
   *  the GPU about 14 ms (measured at 1920 x 1080), so a frame that makes one is late. A movie that can make groups
   *  gets the largest margin, the group target of the top level, two temp targets and three px targets (as many as
   *  the six movies of the web player use). A mod can add filters, so a movie with mods counts as such a movie. Any
   *  other movie gets one temp target (the paints with alpha) and one px target (the paints of large fills). */
  private warmTargets() {
    const groups = this.player instanceof ModPlayer || groupsIn(this.player.doc);
    if (groups) {
      if (this.am < GM_MAX) this.dropTargets(GM_MAX);
      this.groups[0] ??= this.groupTarget(1, true);
    }
    const all = this.area(-this.gm, -this.gm, this.sw + this.gm, this.sh + this.gm);
    const first = this.temp(all), made = [...this.groups, first];
    if (groups) made.push(this.temp(all, first.texture));
    const px = new THREE.Vector4(0, 0, all.z / SS, all.w / SS), taken: THREE.Texture[] = [];
    for (let i = 0; i < (groups ? 3 : 1); i++) {
      const t = this.pxTemp(px, ...taken);
      taken.push(t.texture);
      made.push(t);
    }
    if (groups) this.filters.warmBlocks(made[made.length - 1]!);
    for (const t of made) {
      t.scissorTest = false;
      this.clear(t, [0, 0, 0, 0]);
    }
  }

  /** Starts a frame: clears the composition target to `bg` (sRGB 0..255, alpha 0..255). Until `end`, the renderer's
   *  `autoClear` is off. */
  begin(bg: Rgba) {
    this.callerAutoClear = this.gl.autoClear;
    this.gl.autoClear = false;
    this.frame++;
    if (this.scanRects > SCAN_BUDGET) this.trimScans();
    if (this.saffrons.size > 256) this.dropSaffrons(() => true);
    this.target = this.comp;
    this.tm = 0;
    this.level = 0;
    this.comp.scissorTest = false;
    this.clear(this.comp, bg);
  }

  /** Clips what follows to `r` (device px), or ends the clip (null). */
  clip(r: Rect | null) {
    this.flush();
    if (!r) { this.comp.scissorTest = false; return; }
    const x0 = Math.max(0, Math.round(r.xmin) * SS), y0 = Math.max(0, Math.round(r.ymin) * SS);
    const x1 = Math.min(this.sw, Math.round(r.xmax) * SS), y1 = Math.min(this.sh, Math.round(r.ymax) * SS);
    this.comp.scissor.set(x0, this.sh - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    this.comp.scissorTest = true;
  }

  /** Fills rectangle `r` (device px) with `color` (sRGB 0..255, alpha 0..255), with no mask (a stage, a tile). */
  fillRect(r: Rect, color: Rgba) {
    const d = this.paints.next();
    this.solid(d.u, color, undefined);
    d.mesh.geometry = QUAD;
    setMatrix(d.mesh, boxMatrix([r.xmin * SS, r.ymin * SS, r.xmax * SS, r.ymax * SS]));
    d.u.margin!.value = 0;
    d.mat.stencilWrite = false;
    this.push(d);
    this.ink(r.xmin * SS, r.ymin * SS, r.xmax * SS, r.ymax * SS);
  }

  /** Draws the movie at `tick` as an embedded player shows it: the stage in the movie's background colour, the content
   *  clipped to the stage. `view` maps twips to device px; `px` is device px per stage px (filter sizes). */
  draw(tick: number, view: Matrix, px: number) {
    const st = this.player.doc.stage;
    const r = box(view, { xmin: st.x, xmax: st.x + st.width, ymin: st.y, ymax: st.y + st.height });
    this.clip(r);
    this.fillRect(r, this.player.doc.background);
    this.rootView = scaled(view, SS);
    this.frameKey = runsKey(tick, view, px);
    for (const [k, e] of this.runsAhead) if (e.tick < tick) this.runsAhead.delete(k);
    this.drawList(this.player.at(tick), view, px);
    this.frameKey = '';
    this.rootView = null;
    this.clip(null);
  }
  /** The tick, view and px of the frame that `draw` draws (`runsKey`); empty outside `draw`. */
  private frameKey = '';
  /** The span runs of frames to come by `runsKey`, found by the workers (`prepareRuns`); null while a worker finds
   *  them. */
  private runsAhead = new Map<string, { tick: number; found: { float: Uint8Array | null } }>();

  /** Has `pool` find the span runs (spans.ts) of tick `tick` (display list `root`, as `draw` with `view` and `px`
   *  draws it), when a bitmap fill there takes the table path. 'none': nothing to find (or found already), 'sent', or
   *  'missing': the cache does not hold the samples of all its fills and lines yet. */
  prepareRuns(tick: number, root: Instance, view: Matrix, px: number, pool: ScanPool): 'none' | 'sent' | 'missing' {
    const key = runsKey(tick, view, px);
    if (this.runsAhead.has(key) || !tablePaths(this.player, root, undefined)) return 'none';
    const runs = new SpanRuns(this.w, this.h, SS);
    this.dry = runs;
    this.probe = true;
    this.missing = false;
    this.rootView = scaled(view, SS);
    this.children(root, this.rootView, undefined, px * SS, 0);
    this.rootView = null;
    this.probe = false;
    this.dry = null;
    if (this.missing) return 'missing';
    if (!runs.any) return 'none';
    const found: { float: Uint8Array | null } = { float: null };
    this.runsAhead.set(key, { tick, found });
    pool.spans(this.player.doc, key, runs, (f) => { found.float = f; });
    return 'sent';
  }

  /** Tick `tick` shows the picture of tick `from` (the same `view` and `px`): it takes the span runs of that tick. False
   *  when there are none. */
  repeatRuns(from: number, tick: number, view: Matrix, px: number): boolean {
    const e = this.runsAhead.get(runsKey(from, view, px));
    if (e) this.runsAhead.set(runsKey(tick, view, px), { tick, found: e.found });
    return e !== undefined;
  }
  /** The edits of a mod changed: the span runs found for the ticks ahead do not hold. */
  dropRunsAhead() {
    this.runsAhead.clear();
  }

  /** While `prepareRuns` walks: covered samples come from the cache only; `missing`: one was not there. */
  private probe = false;
  private missing = false;

  /** Finds the fills of display list `root` (a tick of the movie, as `draw` with `view` and `px` would draw it, in
   *  `ahead` frames) that have no covered samples in the cache, and has `pool` scan them in its workers. The results
   *  go into the cache as they come, and the cache keeps them until that frame. Lines, text bitmaps, groups in
   *  perspective and small paths are left to the frame. `root` can come from another player of the same document
   *  (ScanAhead), so the player of the frames keeps its place. */
  prefetch(root: Instance, view: Matrix, px: number, pool: ScanPool, ahead: number) {
    this.pool = pool;
    const plan: NonNullable<typeof this.plan> = (this.plan = new Map());
    const use = (this.planUse = this.frame + ahead);
    // the margin of the group targets as `drawList` makes it for this display list
    this.planGm = Math.max(this.gm, Math.min(GM_MAX, Math.ceil(filtersReach(root, px * SS) / GM_STEP) * GM_STEP));
    this.rootView = scaled(view, SS);
    this.children(root, this.rootView, undefined, px * SS, 0);
    this.rootView = null;
    this.plan = null;
    if (plan.size) pool.run(this.player.doc, [...plan.values()], (k, fill) => { const p = plan.get(k)!; this.arrive(p.set.key, p.i, fill, use); });
  }
  private planGm = 0;
  /** In `prefetch`: the frame that draws the planned tick. */
  private planUse = 0;

  /** A scan of a worker for path `i` of the set with key `key`, for the frame `use`: it goes into the cache unless the
   *  cache has the rows already. */
  private arrive(key: string, i: number, fill: ScanFill, use: number) {
    let set = this.scans.get(key);
    // the cache dropped the set meanwhile
    if (!set) this.scans.set(key, (set = { key, of: [] }));
    const e = set.of[i];
    if (e && e.s.lo <= fill.lo && e.s.hi >= fill.hi) { e.used = Math.max(e.used, use); return; }
    if (e) this.dropScan(set, i, e);
    this.keepScan(set, i, { s: fill, geo: null, used: Math.max(e?.used ?? 0, use), drawn: -2 });
  }

  private keepScan(set: ScanSet, i: number, e: Scan) {
    set.of[i] = e;
    this.scanRects += e.s.rects.length >> 2;
  }

  private dropScan(set: ScanSet, i: number, e: Scan) {
    if (e.geo) dropRects(e.geo);
    this.scanRects -= e.s.rects.length >> 2;
    set.of[i] = undefined;
  }

  /** Draws the children of `inst` (any display list, such as one that a scene builds from library symbols) with the
   *  rules of the movie: depth order, masks, filters, blend modes. No stage, no background. */
  drawList(inst: Instance, view: Matrix, px: number) {
    const sp = px * SS;
    this.room(filtersReach(inst, sp));
    const m = scaled(view, SS);
    const runs = this.target === this.comp && tablePaths(this.player, inst, undefined);
    if (runs) this.spanRuns(inst, m, sp);
    this.useRuns = runs;
    this.children(inst, m, undefined, sp, 0);
    this.useRuns = false;
  }

  /** Finds the span runs of the display list under `inst` (spans.ts) into `runs`: the fills and lines in paint order,
   *  without drawing. Masks, groups and perspective groups are left out. */
  private spanRuns(inst: Instance, m: Matrix, px: number) {
    const ahead = this.runsAhead.get(this.frameKey)?.found.float;
    let float: Uint8Array;
    if (ahead) float = ahead;
    else {
      const runs = new SpanRuns(this.w, this.h, SS);
      this.dry = runs;
      this.children(inst, m, undefined, px, 0);
      this.dry = null;
      float = runs.float();
    }
    let t = this.runs;
    if (!t) {
      t = byteTexture(float, this.w, this.h, THREE.RedFormat);
      t.unpackAlignment = 1;
      this.runs = t;
    }
    t.image.data = float;
    t.needsUpdate = true;
  }

  /** While `draw` draws the movie: root twips to samples. Objects with a bitmap in Flash Player then draw where
   *  Flash Player puts that bitmap (`cacheSnap`). */
  private rootView: Matrix | null = null;

  /** Makes the margin of the group targets at least `need` samples (to GM_MAX). Only between groups. Targets without
   *  room for it are dropped. A larger margin never changes a picture, so the margin only grows. */
  private room(need: number) {
    const gm = Math.min(GM_MAX, Math.ceil(need / GM_STEP) * GM_STEP);
    if (gm <= this.gm) return;
    this.flush();
    if (gm > this.am) this.dropTargets(gm);
    this.gm = gm;
    this.gcam = new THREE.OrthographicCamera(-gm, this.sw + gm, -gm, this.sh + gm, -1, 1);
    this.gcam.matrixWorldAutoUpdate = false;
    for (const t of [...this.groups, ...this.temps]) t.viewport.set(0, 0, this.sw + 2 * gm, this.sh + 2 * gm);
    for (const t of this.pxTemps) t.viewport.set(0, 0, (this.sw + 2 * gm) / SS, (this.sh + 2 * gm) / SS);
  }

  /** Drops the group and filter targets: the new ones have room for margin `am`. */
  private dropTargets(am: number) {
    for (const t of [...this.groups, ...this.temps, ...this.pxTemps]) t.dispose();
    this.groups = [];
    this.temps = [];
    this.pxTemps = [];
    this.am = am;
  }

  /** A new group or filter target (`div` 1: samples, SS: px) with room for margin `am`, drawing in margin `gm`. */
  private groupTarget(div: number, withStencil: boolean): THREE.WebGLRenderTarget {
    const t = target((this.sw + 2 * this.am) / div, (this.sh + 2 * this.am) / div, withStencil);
    t.viewport.set(0, 0, (this.sw + 2 * this.gm) / div, (this.sh + 2 * this.gm) / div);
    return t;
  }

  /** The box x0..x1, y0..y1 (frame samples, rows top down) as an area of a group target (GL texels: x0, y0, x1, y1). */
  private area(x0: number, y0: number, x1: number, y1: number): THREE.Vector4 {
    const gm = this.gm;
    return new THREE.Vector4(x0 + gm, this.sh + gm - y1, x1 + gm, this.sh + gm - y0);
  }

  /** Ends the frame: writes the composition target into `out` (linear colour, straight alpha) and gives the renderer
   *  its `autoClear` back. */
  end(out: THREE.WebGLRenderTarget) {
    this.flush();
    this.comp.scissorTest = false;
    this.outPass.u.src!.value = this.comp.texture;
    this.outPass.render(this.gl, out);
    this.gl.autoClear = this.callerAutoClear;
  }

  /** Drops the cached geometry of character `id` (after its shape data or font glyphs changed). */
  invalidate(id: number) {
    this.pool?.forget(this.player.doc);
    this.dropGeometry((k) => k.startsWith(`${id}|`) || k.startsWith(`L${id}|`) || k.startsWith(`f${id}|`) || k.startsWith(`e${id}|`));
    const e = this.edits.get(id);
    if (e) { e.tex.dispose(); this.edits.delete(id); }
    const ch = this.player.char(id);
    this.dropSaffrons((k) => ch?.kind === 'font' || k.startsWith(`${id}|`));
  }

  private dropSaffrons(drop: (key: string) => boolean) {
    this.saffrons.drop(drop);
    this.dropGeometry((k) => k.startsWith('s'));
  }

  private dropGeometry(drop: (key: string) => boolean) {
    for (const [k, set] of this.scans) {
      if (!drop(k)) continue;
      set.of.forEach((e, i) => { if (e) this.dropScan(set, i, e); });
      this.scans.delete(k);
    }
    this.lastFills = this.lastLines = null;
  }

  dispose() {
    dropComp(this.gl, this.comp);
    for (const t of [...this.groups, ...this.temps, ...this.pxTemps]) t.dispose();
    this.dropGeometry(() => true);
    this.textures.dispose();
    for (const e of this.edits.values()) e.tex.dispose();
    this.dropSaffrons(() => true);
    this.runs?.dispose();
    for (const p of this.pools) p.dispose();
    for (const b of this.runBuffers) b?.dispose();
    for (const p of this.passes) p.dispose();
    this.filters.dispose();
  }

  // ------------------------------------------------------------ queue

  /** Queues a draw (after the open run). */
  private push(d: Draw) {
    this.closeRun();
    this.pushRaw(d);
  }

  /** The boxes (target samples: x0, y0, x1, y1 each) where the queued draws can write colour. A byte cover reads a copy
   *  of the target under its box: the queue has to render before that copy only when one of them meets it (`under`). */
  private inked: number[] = [];
  private ink(x0: number, y0: number, x1: number, y1: number) {
    this.inked.push(x0, y0, x1, y1);
  }

  private pushRaw(d: Draw) {
    d.mesh.renderOrder = this.list.length;
    this.list.push(d.mesh);
  }

  /** Renders the queued draws into the target, in order. */
  private flush() {
    this.closeRun();
    this.inked.length = 0;
    if (!this.list.length) return;
    this.sendRuns();
    this.batch.children = this.list;
    this.gl.setRenderTarget(this.target);
    this.gl.render(this.batch, this.tm ? this.gcam : this.cam);
    this.batch.children = [];
    this.list = [];
    for (const p of this.pools) p.reset();
  }

  /** Adds the rectangles of a fill (`scan`), moved by `tx`, `ty` samples, in colour `c` (sRGB 0..255) to the open run.
   *  Full arrays draw first and a new run takes the rest: the draws write in order, so the parts draw as one. */
  private runSpans(s: ScanFill, tx: number, ty: number, c: Rgba) {
    const t = s.rects;
    // the bytes r, g, b, a in memory order: WebGL hosts are little endian
    const word = c[0] | (c[1] << 8) | (c[2] << 16) | (c[3] << 24);
    for (let i = 0; i < t.length;) {
      if (this.rn === RUN_MAX) this.flush();
      const P = this.runPos;
      const k = Math.min(RUN_MAX - this.rn, (t.length - i) >> 2);
      for (let o = this.rn * 4, end = i + 4 * k; i < end; i += 4, o += 4) {
        P[o] = t[i]! + tx; P[o + 1] = t[i + 1]! + ty; P[o + 2] = t[i + 2]! + tx; P[o + 3] = t[i + 3]! + ty;
      }
      this.runCol.fill(word, this.rn, this.rn + k);
      this.rn += k;
    }
  }

  /** Queues the open run as one draw (tested against the open masks). */
  private closeRun() {
    const from = this.r0, n = this.rn - from;
    if (!n) return;
    this.r0 = this.rn;
    const d = this.runDraws.next();
    this.queuedRuns.push({ d, from, n });
    setMatrix(d.mesh, IDENTITY);
    stencil(d.mat, THREE.EqualStencilFunc, this.level, 0xff, 0, THREE.KeepStencilOp, THREE.KeepStencilOp);
    this.pushRaw(d);
  }

  /** Gives the queued runs their rectangles, in the smallest buffer that holds them. */
  private sendRuns() {
    const n = this.rn;
    if (!n) return;
    const i = RUN_SIZES.findIndex((s) => s >= n), b = (this.runBuffers[i] ??= new RunBuffer(RUN_SIZES[i]!, this.runPos, this.runCol));
    b.send(n);
    this.queuedRuns.forEach((r, k) => { r.d.mesh.geometry = b.part(k, r.from, r.n); });
    this.queuedRuns = [];
    this.rn = this.r0 = 0;
  }

  private clear(t: THREE.WebGLRenderTarget, c: Rgba) {
    const keep = this.gl.getClearColor(new THREE.Color()), keepA = this.gl.getClearAlpha(), a = c[3] / 255;
    this.gl.setRenderTarget(t);
    this.gl.setClearColor(this.clearColour.setRGB((c[0] / 255) * a, (c[1] / 255) * a, (c[2] / 255) * a, THREE.LinearSRGBColorSpace), a);
    this.gl.clear(true, true, true);
    this.gl.setClearColor(keep, keepA);
  }

  /** Clips the draws into target `t` to `area` (GL texels: x0, y0, x1, y1). */
  private scissor(t: THREE.WebGLRenderTarget, area: THREE.Vector4) {
    t.scissor.set(area.x, area.y, area.z - area.x, area.w - area.y);
    t.scissorTest = true;
  }

  /** Clips target `t` to `area` and clears it there. */
  private clearIn(t: THREE.WebGLRenderTarget, area: THREE.Vector4) {
    this.scissor(t, area);
    this.clear(t, [0, 0, 0, 0]);
  }

  // ------------------------------------------------------------ display list

  private children(inst: Instance, m: Matrix, cx: ColorTransform | undefined, px: number, nest: number) {
    const list = [...inst.children.values()].sort((a, b) => a.depth - b.depth);
    const open: number[] = [];
    for (const c of list) {
      while (open.length && c.depth > open[open.length - 1]!) { this.popMask(); open.pop(); }
      if (c.clip !== undefined) {
        this.pushMask(c, onGrid(mul(m, c.matrix)));
        open.push(c.clip);
        continue;
      }
      if (!c.visible) continue;
      const ccx = cxMul(cx, c.cx);
      if (c.persp) { this.perspGroup(c, m, ccx, nest); continue; }
      const raw = mul(m, c.matrix);
      const cache = this.rootView ? c.cache : undefined;
      const cm = cache ? cacheSnap(raw, cache.dx, cache.dy, this.rootView!, SS) : onGrid(raw);
      // the parts of the bitmap that Flash Player drew again later, each at the part of a px of its own tick
      const patches = cache?.patches?.map((p) => ({ m: cacheSnap(raw, cache.dx - p.dx, cache.dy - p.dy, this.rootView!, SS), box: p.box })) ?? [];
      const moved = patches.some((p) => p.m.tx !== cm.tx || p.m.ty !== cm.ty);
      // a layer without a colour transform is its content drawn in place: no group, so no rounding of a group target
      const blend = c.blend !== undefined && c.blend in BLEND_MODE && (c.blend !== 'layer' || !!ccx);
      if (c.filters?.length || blend || moved) this.group(c, cm, ccx, px, nest, moved ? patches : []);
      else this.content(c.char, c, cm, ccx, px, nest);
    }
    while (open.length) { this.popMask(); open.pop(); }
  }

  /** Draws character `char` (`inst` holds its playhead and ratio; null for a button state). */
  private content(char: number, inst: Instance | null, m: Matrix, cx: ColorTransform | undefined, px: number, nest: number) {
    const ch = this.player.char(char);
    if (!ch) return;
    switch (ch.kind) {
      case 'shape': case 'morph': this.shape(ch, m, cx, shapeRatio(ch, inst), px); break;
      case 'text': this.text(ch, m, cx); break;
      case 'edittext': this.edit(ch, m, cx); break;
      case 'video': this.video(ch, inst, m, cx); break;
      case 'sprite': case 'button': this.children(inst ?? this.player.still(char), m, cx, px, nest); break;
      default: break;
    }
  }

  private shape(s: Shape | MorphShape, m: Matrix, cx: ColorTransform | undefined, r: number, px: number) {
    const name = `${s.id}`;
    eachPath(
      s, r,
      (f, k, d) => this.fillPath(name, k, () => [d.path, endOf(s, k)], m, r, f, cx),
      (l, k) => this.stroke(s, k, l, m, r, cx, px),
    );
  }

  private text(t: StaticText, m: Matrix, cx: ColorTransform | undefined) {
    if (t.csm && saffronDraws(t, scaled(m, 1 / SS))) { this.saffron(t, t.csm, m, cx); return; }
    eachGlyph(this.player, t, m, 1, (font, g, gm, run) => this.fillPath(`f${font.id}`, g, () => [font.glyphs[g] ?? []], gm, 0, { type: 'solid', color: run.color }, cx));
  }

  /** Advanced anti-aliased text (CSMTextSettings): its text bitmap (saffron.ts) on the device px grid, each
   *  texel over SS x SS samples. It blends in bytes as Flash Player blends text (`textByte`), with the density of
   *  each channel (LCD text, `lcdText`, has its own density in each channel), over a copy of the target under it. */
  private saffron(t: StaticText, csm: Csm, ms: Matrix, cx: ColorTransform | undefined) {
    if (this.plan) return;
    const m = scaled(ms, 1 / SS);
    const e = this.saffrons.get(t, csm, m, cx, this.lcdText && this.textBase === null);
    if (!e) return;
    const { b } = e;
    const [ox, oy] = origin(t, m, this.textBase ?? [0, 0], this.saffrons.version);
    const rect: Box = [b.x, b.y, b.x + b.w, b.y + b.h];
    const dm: Matrix = { a: SS, b: 0, c: 0, d: SS, tx: ox * SS, ty: oy * SS };
    const gk = `s${t.id}:${rect.join(',')}`;
    const sc = this.scan(gk, 0, () => [rectPath(rect)], dm, 0);
    if (this.dry) { this.dry.layer(sc.s.rects, dm.tx, dm.ty, false); return; }
    this.markFill(sc, dm.tx, dm.ty);
    const bm = mul(dm, boxMatrix(rect));
    const dst = this.under(bm);
    if (!dst) return;
    const d = this.fringes.next();
    this.paint(d.u, { type: 'texture', tex: e.tex, w: b.w, h: b.h, matrix: { a: 1, b: 0, c: 0, d: 1, tx: b.x, ty: b.y }, smooth: false }, dm, undefined);
    d.u.kind!.value = 5;
    d.u.tex2!.value = e.density;
    this.pushCover(d, bm, dst);
  }

  /** An edit text: its lines drawn with Canvas2D (as draw.ts draws them) at the device scale, as a texture. */
  private edit(t: EditText, m: Matrix, cx: ColorTransform | undefined) {
    if (this.plan) return;
    const b = t.bounds, k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    const w = Math.min(4096, Math.ceil((b.xmax - b.xmin) * k)), h = Math.min(4096, Math.ceil((b.ymax - b.ymin) * k));
    if (w <= 0 || h <= 0) return;
    const key = `${w}x${h}|${k}|${JSON.stringify(cx ?? null)}`;
    let e = this.edits.get(t.id);
    if (e?.key !== key) {
      e?.tex.dispose();
      const cv = e?.cv ?? document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const c = cv.getContext('2d')!;
      const [r, g, bl, a] = cxColor(t.color ?? [0, 0, 0, 255], cx);
      c.setTransform(k, 0, 0, k, -b.xmin * k, -b.ymin * k);
      c.fillStyle = `rgba(${r},${g},${bl},${a / 255})`;
      editLines(c, t, this.player);
      const tex = nearest(new THREE.CanvasTexture(cv));
      e = { key, cv, tex };
      this.edits.set(t.id, e);
    }
    const rect: Box = [b.xmin, b.ymin, b.xmax, b.ymax];
    const paint: Paint = { type: 'texture', tex: e.tex, w, h, matrix: { a: 1 / k, b: 0, c: 0, d: 1 / k, tx: b.xmin, ty: b.ymin }, smooth: true };
    this.fillPath(`e${t.id}`, 0, () => [rectPath(rect)], m, 0, paint, undefined);
  }

  // ------------------------------------------------------------ fills and lines

  /**
   * A fill path (path `i` of the shape or font `name`; `path` gives its outline and morph end) under `m` (twips to
   * samples, translation in whole samples): the samples that Flash Player covers (`scan`). An opaque solid paint joins the open run as
   * rectangles. Any other paint sets the coverage bit with them and covers their box.
   */
  private fillPath(name: string, i: number, path: () => [PathData, PathData?], m: Matrix, r: number, p: Paint, cx: ColorTransform | undefined) {
    const c = p.type === 'solid' ? solidColor(p.color, cx) : undefined;
    if (c && c[3] === 0) return;
    if (this.plan) { this.want(name, i, path, m, r); return; }
    const e = this.scan(name, i, path, m, r);
    if (!e.s.rects.length) return;
    if (this.dry) {
      this.dry.layer(e.s.rects, m.tx, m.ty, c ? c[3] === 255 : paintOpaque(this.player, p, cx));
      if (p.type === 'bitmap' && cxPath(this.player.char(p.bitmap), cx) === 1) this.dry.need(e.s.box[1] + m.ty, e.s.box[3] + m.ty);
      return;
    }
    if (this.offTarget(e.s, m.tx, m.ty)) return;
    if (c && c[3] === 255) this.opaque(e, m.tx, m.ty, c);
    else this.coverFill(e, m.tx, m.ty, c, p, m, cx);
  }

  /** True when no sample of `s`, moved by `tx`, `ty` samples, is in the target (its margin counts). */
  private offTarget(s: ScanFill, tx: number, ty: number): boolean {
    const b = s.box, tm = this.tm;
    return b[2] + tx <= -tm || b[0] + tx >= this.sw + tm || b[3] + ty <= -tm || b[1] + ty >= this.sh + tm;
  }

  /** Draws the rectangles of a fill or a line, moved by `tx`, `ty` samples, in the opaque colour `c`. A scan drawn in
   *  this frame or the frame before draws again: it draws its geometry. A new scan can be gone in the next frame, and
   *  a geometry made for one draw costs more than the run. */
  private opaque(e: Scan, tx: number, ty: number, c: Rgba) {
    const again = e.geo !== null || e.drawn >= this.frame - 1;
    e.drawn = this.frame;
    if (again && e.s.rects.length >= OWN_DRAW * 4) this.solidFill(e, tx, ty, c);
    else this.runSpans(e.s, tx, ty, c);
    const b = e.s.box;
    this.ink(b[0] + tx, b[1] + ty, b[2] + tx, b[3] + ty);
  }

  /** An opaque solid fill of many rectangles, moved by `tx`, `ty` samples, in colour `c`: its own draw of the geometry
   *  of its scan. The GPU keeps the geometry from frame to frame, so the rectangles go to the GPU once, not each frame
   *  in the run. */
  private solidFill(e: Scan, tx: number, ty: number, c: Rgba) {
    const d = this.fillSolids.next();
    (d.u.color!.value as THREE.Vector4).set(c[0] / 255, c[1] / 255, c[2] / 255, 1);
    d.mesh.geometry = e.geo ??= rectGeometry(e.s.rects);
    setMatrix(d.mesh, { a: 1, b: 0, c: 0, d: 1, tx, ty });
    stencil(d.mat, THREE.EqualStencilFunc, this.level, 0xff, 0, THREE.KeepStencilOp, THREE.KeepStencilOp);
    this.push(d);
  }

  /** Paints the rectangles of a fill, moved by `tx`, `ty` samples, under the open masks: in solid colour `c` with
   *  alpha (premultiplied bytes, `solidColor`), else in paint `p`. The rectangles of a fill do not overlap, so they
   *  paint at once, with no coverage bit and no cover over their box. A paint with alpha blends in bytes over a copy
   *  of the target under their box. A large fill finds the colour of its paint once for each device px (`pxPaint`),
   *  not once for each sample. */
  private coverFill(e: Scan, tx: number, ty: number, c: Rgba | undefined, p: Paint, m: Matrix, cx: ColorTransform | undefined) {
    const b = e.s.box;
    const bytes = c !== undefined || !paintOpaque(this.player, p, cx);
    const dst = bytes ? this.under(boxMatrix([b[0] + tx, b[1] + ty, b[2] + tx, b[3] + ty])) : null;
    if (bytes && !dst) return;
    const px = !c && (b[2] - b[0]) * (b[3] - b[1]) >= PX_PAINT_MIN ? this.pxPaint(p, m, cx, b, tx, ty, bytes) : null;
    const d = (c ? this.fillFlatsB : px ? (bytes ? this.pxCoversB : this.pxCovers) : bytes ? this.fillPaintsB : this.fillPaints).next();
    if (c) (d.u.color!.value as THREE.Vector4).set(c[0] / 255, c[1] / 255, c[2] / 255, c[3] / 255);
    else if (px) d.u.px!.value = px;
    else this.paint(d.u, p, m, cx);
    d.u.shift!.value = this.gm - this.tm;
    if (dst) d.u.dst!.value = dst;
    d.mesh.geometry = e.geo ??= rectGeometry(e.s.rects);
    setMatrix(d.mesh, { a: 1, b: 0, c: 0, d: 1, tx, ty });
    stencil(d.mat, THREE.EqualStencilFunc, this.level, 0xff, 0, THREE.KeepStencilOp, THREE.KeepStencilOp);
    this.push(d);
    this.ink(b[0] + tx, b[1] + ty, b[2] + tx, b[3] + ty);
    // the next fill can take the same px target
    if (px) this.flush();
  }

  /** The paint `p` of a fill with box `b` (local samples, moved by `tx`, `ty`), one texel for each device px, in a px
   *  target of the group size: in bytes when `bytes` (FRAG_PAINT `pxPass`). Returns its texture. */
  private pxPaint(p: Paint, m: Matrix, cx: ColorTransform | undefined, b: Box, tx: number, ty: number, bytes: boolean): THREE.Texture {
    // the queued draws can read a px target
    this.flush();
    const gm = this.gm, w = (this.sw + 2 * gm) / SS, h = (this.sh + 2 * gm) / SS;
    const area = this.pxArea.set(
      Math.max(Math.floor((b[0] + tx + gm) / SS) - 1, 0), Math.max(Math.floor((this.sh + gm - b[3] - ty) / SS) - 1, 0),
      Math.min(Math.ceil((b[2] + tx + gm) / SS) + 1, w), Math.min(Math.ceil((this.sh + gm - b[1] - ty) / SS) + 1, h),
    );
    const t = this.pxTemp(area);
    const d = this.pxPaints.next();
    this.paint(d.u, p, m, cx);
    d.u.bytes!.value = bytes;
    d.u.shift!.value = gm - this.tm;
    d.mesh.geometry = QUAD;
    setMatrix(d.mesh, boxMatrix([b[0] + tx, b[1] + ty, b[2] + tx, b[3] + ty]));
    this.batch.children = [d.mesh];
    this.gl.setRenderTarget(t);
    this.gl.render(this.batch, this.gcam);
    this.batch.children = [];
    return t.texture;
  }
  private pxArea = new THREE.Vector4();

  /** In `prefetch`: a scan of a fill path (as `scan` keys it) for the workers, unless the cache has its rows or a
   *  worker scans it already. A path of a few edges scans fast enough in the frame. The rows: those of the target and
   *  a quarter of its height more on each side, and the rows the cache has (a fill that moves keeps all the rows it
   *  went through, as the ticks between keep their own rows). */
  private want(name: string, i: number, path: () => [PathData, PathData?], m: Matrix, r: number) {
    const odd = Math.abs(m.tx) % 2;
    this.wantRows(this.fillSet(name, m, r), i * 2 + odd, m.ty, path, MIN_PREFETCH, (k, lo, hi) => (
      { kind: 'fill', key: k, path: `${name}:${i}`, r, a: m.a, b: m.b, c: m.c, d: m.d, wide: this.stroker.edges.wide, odd, lo, hi }
    ));
  }

  /** `want` of a fill or a line, scan `i` of `set`, moved down by `ty` samples: `job` makes its job (key `k`) for rows
   *  `lo` to `hi` - 1. A path of fewer than `least` numbers is left to the frame. */
  private wantRows(set: ScanSet, i: number, ty: number, path: () => [PathData, PathData?], least: number, job: (k: string, lo: number, hi: number) => ScanJob) {
    const lo = Math.floor(-this.tm - ty), hi = Math.ceil(this.sh + this.tm - ty);
    const e = set.of[i];
    // a scan planned for a tick to come is in use: the cache keeps it until then
    if (e && e.s.lo <= lo && e.s.hi >= hi) { e.used = Math.max(e.used, this.planUse); return; }
    if (path()[0].length < least) return;
    const k = `${set.key}#${i}`, pad = this.sh >> 2, planned = this.plan!.get(k)?.job;
    // the same path at another place in this tick (the same linear matrix): one scan takes the rows of both
    if (planned) {
      planned.lo = Math.min(planned.lo, lo - pad);
      planned.hi = Math.max(planned.hi, hi + pad);
      return;
    }
    if (this.pool!.pending(this.player.doc, k)) return;
    this.plan!.set(k, { job: job(k, Math.min(lo - pad, e?.s.lo ?? Infinity), Math.max(hi + pad, e?.s.hi ?? -Infinity)), get: path, set, i });
  }

  /** The covered samples of a fill path (scan.ts) under the linear part of `m` and the parity of its x translation
   *  (the plugin rounds a half to the even column of the frame), cached. Only the rows of the target are found. A
   *  fill that moved out of its rows is found again with a quarter of the target height more on each side and the
   *  rows it had, so a fill that moves finds itself again. */
  private scan(name: string, i: number, path: () => [PathData, PathData?], m: Matrix, r: number): Scan {
    const odd = Math.abs(m.tx) % 2;
    return this.cached(this.fillSet(name, m, r), i * 2 + odd, m.ty, () => path()[0].length >= MIN_PREFETCH, (lo, hi) => {
      const [a, b] = path();
      return scanFill(a, b, r, m.a, m.b, m.c, m.d, this.stroker.edges.wide, odd, lo, hi);
    });
  }

  /** Scan `i` of `set` for a target moved up by `ty` samples. `find` finds rows `lo` to `hi` - 1 when the cache does
   *  not have them. `ahead`: true when the workers scan this path ahead (`want`); a small path scans fast enough in the
   *  frame. */
  private cached(set: ScanSet, i: number, ty: number, ahead: () => boolean, find: (lo: number, hi: number) => ScanFill): Scan {
    // the rows of the target in local samples (a glyph can have a translation in parts of a sample)
    const lo = Math.floor(-this.tm - ty), hi = Math.ceil(this.sh + this.tm - ty);
    let e = set.of[i];
    if (!e || e.s.lo > lo || e.s.hi < hi) {
      if (this.probe && ahead()) { this.missing = true; return NO_SCAN; }
      let wlo = lo, whi = hi;
      if (e) {
        wlo = Math.min(lo - (this.sh >> 2), e.s.lo);
        whi = Math.max(hi + (this.sh >> 2), e.s.hi);
        this.dropScan(set, i, e);
      }
      e = { s: find(wlo, whi), geo: null, used: 0, drawn: -2 };
      this.keepScan(set, i, e);
      this.pool?.drop(this.player.doc, `${set.key}#${i}`, e.s.lo, e.s.hi);
    }
    e.used = Math.max(e.used, this.frame);
    return e;
  }
  /** The frames begun, and the rectangles in `scans`. */
  private frame = 0;
  private scanRects = 0;

  /** Drops covered samples of past frames (the least recently used first) until the cache holds half of its budget.
   *  Those of the last frame, this frame and the frames to come (planned ahead) go only while the cache holds more
   *  than its budget, the farthest first. The last frame counts: a paused player can draw its tick again. */
  private trimScans() {
    const past = this.frame - 1;
    const rank = (used: number) => (used < past ? used - 2 ** 40 : -used);
    const old: { set: ScanSet; i: number; e: Scan }[] = [];
    for (const set of this.scans.values()) set.of.forEach((e, i) => { if (e) old.push({ set, i, e }); });
    old.sort((x, y) => rank(x.e.used) - rank(y.e.used));
    for (const { set, i, e } of old) {
      if (this.scanRects <= (e.used < past ? SCAN_BUDGET >> 1 : SCAN_BUDGET)) break;
      this.dropScan(set, i, e);
    }
    for (const [k, set] of this.scans) if (!set.of.some((e) => e)) this.scans.delete(k);
    this.lastFills = this.lastLines = null;
  }

  /** The set of the fills of shape or font `name` under the linear part of `m` at ratio `r`. */
  private fillSet(name: string, m: Matrix, r: number): ScanSet {
    const l = this.lastFills;
    if (l && l.name === name && l.a === m.a && l.b === m.b && l.c === m.c && l.d === m.d && l.r === r) return l.set;
    const set = this.setOf(`${name}|${m.a}|${m.b}|${m.c}|${m.d}|${r}`);
    this.lastFills = { name, a: m.a, b: m.b, c: m.c, d: m.d, r, x: 0, y: 0, px: 0, set };
    return set;
  }

  /** The set of the lines of shape `id` under `m` (its translation: the place in a px) at ratio `r`. The width of a line
   *  follows from its style, `m` and `px` (`lineWidth`). */
  private lineSet(id: number, m: Matrix, r: number, px: number): ScanSet {
    const l = this.lastLines, name = `L${id}`;
    if (l && l.name === name && l.a === m.a && l.b === m.b && l.c === m.c && l.d === m.d && l.r === r && l.x === m.tx && l.y === m.ty && l.px === px) return l.set;
    const set = this.setOf(`${name}|${m.a}|${m.b}|${m.c}|${m.d}|${r}|${m.tx}|${m.ty}|${px}`);
    this.lastLines = { name, a: m.a, b: m.b, c: m.c, d: m.d, r, x: m.tx, y: m.ty, px, set };
    return set;
  }

  private setOf(key: string): ScanSet {
    let set = this.scans.get(key);
    if (!set) this.scans.set(key, (set = { key, of: [] }));
    return set;
  }
  /** The last sets: the paths of a shape follow each other. */
  private lastFills: LastSet | null = null;
  private lastLines: LastSet | null = null;

  /** Inverts the coverage bit in the rectangles of a fill, moved by `tx`, `ty` samples. */
  private markFill(e: Scan, tx: number, ty: number) {
    const s = this.fillMarks.next();
    s.mesh.geometry = e.geo ??= rectGeometry(e.s.rects);
    setMatrix(s.mesh, { a: 1, b: 0, c: 0, d: 1, tx, ty });
    stencil(s.mat, THREE.AlwaysStencilFunc, 0, 0xff, BIT, THREE.KeepStencilOp, THREE.InvertStencilOp);
    this.push(s);
  }

  /** A line as the stroker of Flash Player draws it (stroker.ts): at least 1 device px wide, and a no-scale width
   *  in stage px. An opaque solid line joins the open run; any other line draws with the stencil (overlaps count
   *  once, so a line with alpha has no darker joints). A line with a gradient fill takes the gradient as a fill of
   *  its outline does. */
  private stroke(s: Shape | MorphShape, k: number, l: LineStyle, m: Matrix, r: number, cx: ColorTransform | undefined, px: number) {
    const grad = l.fill && l.fill.type !== 'solid' && l.fill.type !== 'bitmap' ? l.fill : undefined;
    const c = solidColor(l.color, cx);
    if (!grad && c[3] === 0) return;
    const w = lineWidth(l, m, px), pen = this.player.pen;
    // the outline is found at the place of the line in its px: a move by whole px (SS samples) moves it unchanged
    const x = m.tx - mod(m.tx, SS), y = m.ty - mod(m.ty, SS);
    const at: Matrix = { a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx - x, ty: m.ty - y };
    const set = this.lineSet(s.id, at, r, px);
    const path = (): [PathData, PathData?] => [s.paths[k]!.path, endOf(s, k)], t = penWidth(w, l.pixelHinting, m, pen);
    // a line costs more than a fill of as many points (joins, caps, both sides): the workers take every line
    if (this.plan) {
      this.wantRows(set, k * 2, y, path, 0, (id, lo, hi) => ({
        kind: 'line', key: id, path: `${s.id}:${k}`, r, lo, hi, m: at, t, pen, version: this.player.doc.swfVersion,
        shape: { join: l.join, miter: l.miter, startCap: l.startCap, endCap: l.endCap, noClose: l.noClose, pixelHinting: l.pixelHinting },
      }));
      return;
    }
    const e = this.cached(set, k * 2, y, () => true, (lo, hi) => {
      const st = this.stroker, [a, b] = path();
      st.edges.clear(lo, hi);
      st.stroke(a, b, r, at, t, l, pen);
      return st.edges.fill(true);
    });
    const f = e.s;
    if (!f.rects.length) return;
    if (this.dry) { this.dry.layer(f.rects, x, y, !grad && c[3] === 255); return; }
    if (this.offTarget(f, x, y)) return;
    if (!grad && c[3] === 255) { this.opaque(e, x, y, c); return; }
    this.line(f, x, y);
    const bm = boxMatrix([f.box[0] + x, f.box[1] + y, f.box[2] + x, f.box[3] + y]);
    if (grad) this.paintBox(bm, grad, m, cx);
    else this.flat(bm, c);
  }

  /** The rectangles of a line, moved by `tx`, `ty` samples, set the coverage bit. A cover over their box paints it. */
  private line(f: ScanFill, tx: number, ty: number) {
    const s = this.lines.next();
    upload(s, f.rects.length / 4, 1024, f.rects);
    setMatrix(s.mesh, { a: 1, b: 0, c: 0, d: 1, tx, ty });
    this.push(s);
  }

  /** A cover of the box of matrix `bm` in paint `p` (`m` maps local units to device samples). A paint that can have
   *  alpha blends in bytes as Flash Player does (FRAG_PAINT `bytes`, over a copy of the target, see `flat`). */
  private paintBox(bm: Matrix, p: Paint, m: Matrix, cx: ColorTransform | undefined) {
    const bytes = !paintOpaque(this.player, p, cx), dst = bytes ? this.under(bm) : null;
    if (bytes && !dst) return;
    const d = (bytes ? this.paintsB : this.paints).next();
    this.paint(d.u, p, m, cx);
    this.pushCover(d, bm, dst);
  }

  /** Queues cover `d` over the box of matrix `bm` where the coverage bit is set and the open masks match; the cover
   *  clears the bit. `dst`: the copy of the target under the box for a cover that blends in bytes, or null. */
  private pushCover(d: Draw, bm: Matrix, dst: THREE.Texture | null) {
    if (dst) { d.u.dst!.value = dst; d.u.shift!.value = this.gm - this.tm; }
    d.mesh.geometry = QUAD;
    setMatrix(d.mesh, bm);
    d.u.margin!.value = SS;
    stencil(d.mat, THREE.EqualStencilFunc, BIT | this.level, 0xff, BIT, THREE.ZeroStencilOp, THREE.ZeroStencilOp);
    this.push(d);
    const [x0, y0, x1, y1] = matrixBox(bm);
    this.ink(x0 - SS, y0 - SS, x1 + SS, y1 + SS);
  }

  /** Copies the target under the box of matrix `bm` (device samples, with the margin of VERT_BOX) into a temp target
   *  of the group size; returns its texture, or null when the box is off the target. The queued draws render first when
   *  one of them writes there: the copy needs its px, or it reads its own copy from the same part of the temp target. */
  private under(bm: Matrix): THREE.Texture | null {
    const gm = this.gm, e = 2 * SS, b = matrixBox(bm);
    const l = Math.floor(b[0]) - e, t = Math.floor(b[1]) - e, r = Math.ceil(b[2]) + e, m = Math.ceil(b[3]) + e;
    const x0 = Math.max(l + gm, 0), x1 = Math.min(r + gm, this.sw + 2 * gm), y0 = Math.max(this.sh - m + gm, 0), y1 = Math.min(this.sh - t + gm, this.sh + 2 * gm);
    if (x1 <= x0 || y1 <= y0) return null;
    const ink = this.inked;
    for (let i = 0; i < ink.length; i += 4) {
      if (ink[i]! < r && ink[i + 2]! > l && ink[i + 1]! < m && ink[i + 3]! > t) { this.flush(); break; }
    }
    return this.copy(this.flatArea.set(x0, y0, x1, y1));
  }

  /** A copy of the target inside `area` (texels of a group target) in a temp target whose texture is none of `keep`;
   *  the frame keeps its place (the copy has the margin of a group target). */
  private copy(area: THREE.Vector4, ...keep: THREE.Texture[]): THREE.Texture {
    const t = this.temp(area, this.target.texture, ...keep);
    this.copyPass.u.src!.value = this.target.texture;
    this.copyPass.u.shift!.value = this.gm - this.tm;
    this.copyPass.render(this.gl, t);
    return t.texture;
  }

  /** A cover of the box of matrix `bm` in solid colour `c` (the premultiplied bytes of Flash Player, `solidColor`).
   *  A colour with alpha blends in bytes over a copy of the target under its box (FRAG_FLATB), as Flash Player blends
   *  it (measured). The GPU blend rounds otherwise. */
  private flat(bm: Matrix, c: Rgba) {
    const bytes = c[3] !== 255 && c[3] !== 0, dst = bytes ? this.under(bm) : null;
    if (bytes && !dst) return;
    const d = (bytes ? this.flatsB : this.flats).next();
    (d.u.color!.value as THREE.Vector4).set(c[0] / 255, c[1] / 255, c[2] / 255, c[3] / 255);
    this.pushCover(d, bm, dst);
  }

  private solid(u: Record<string, THREE.IUniform>, c: Rgba, cx: ColorTransform | undefined) {
    const [r, g, b, a] = cxColor(c, cx);
    u.kind!.value = 0;
    (u.color!.value as THREE.Vector4).set(r / 255, g / 255, b / 255, a / 255);
  }

  /** Sets the paint uniforms. `m` maps local units to device px. */
  private paint(u: Record<string, THREE.IUniform>, p: Paint, m: Matrix, cx: ColorTransform | undefined) {
    (u.origin!.value as THREE.Vector2).set(this.tm, this.sh + this.tm);
    if (p.type === 'solid') this.solid(u, p.color, cx);
    else if (p.type === 'bitmap' || p.type === 'texture') this.paintBitmap(u, p, m, cx);
    else this.paintGradient(u, p, m, cx);
  }

  /** The paint uniforms of a bitmap fill or of a picture of the renderer (`texture`). A bitmap fill samples as Flash
   *  Player does (bitmap.ts). A picture samples at the px centre. */
  private paintBitmap(u: Record<string, THREE.IUniform>, p: BitmapPaint, m: Matrix, cx: ColorTransform | undefined) {
    const raw = invert(mul(m, p.matrix));
    const base = p.type === 'texture' ? p : this.textures.bitmap(p.bitmap, 0);
    if (!base || !raw) { this.solid(u, [0, 0, 0, 0], undefined); return; }
    const place = p.type === 'bitmap' ? bitmapPlace(raw, SS, base.w, base.h, p.smooth) : null;
    const t = p.type === 'bitmap' && place!.level > 0 ? this.textures.bitmap(p.bitmap, place!.level)! : base;
    u.kind!.value = 4;
    u.tex!.value = t.tex;
    (u.texSize!.value as THREE.Vector2).set(t.w, t.h);
    u.repeat!.value = p.type === 'bitmap' && p.repeat;
    u.edge!.value = p.type === 'bitmap' && !p.repeat;
    u.pm!.value = place !== null && place.level > 0;
    u.smoothing!.value = place ? place.smooth : p.smooth;
    // FRAG_PAINT `mixing`: 0 floats (a picture), 1 across first, 2 down first
    u.mixing!.value = place ? (bitmapMix(place.inv, p.type === 'bitmap' && p.repeat) === 'xy' ? 1 : 2) : 0;
    if (place) {
      (u.steps!.value as THREE.Vector4).set(...place.steps);
      (u.start!.value as THREE.Vector2).set(...place.start);
    }
    this.setInv(u, place ? place.inv : raw, 1);
    setCx(u, cx);
    u.fade!.value = fadeOf(cx);
    const b = p.type === 'bitmap' ? this.player.char(p.bitmap) : undefined;
    // the fill has alpha unless the bitmap is opaque and the transform cannot lower alpha: a factor of 256/256 or
    // more and no add below 0
    const hasAlpha = b?.kind !== 'bitmap' || b.opaque !== true || (cx !== undefined && (Math.round(cx.am * 256) < 256 || cx.aa < 0));
    u.rim!.value = p.type === 'bitmap' && place && place.smooth && !p.repeat ? bitmapRim(place.steps, hasAlpha, () => this.textures.texels.clearRim(p.bitmap)) : 0;
    u.cxf!.value = cxPath(b, cx);
    // the table path needs the runs of the frame: they are known in the composition target only
    u.useRuns!.value = p.type === 'bitmap' && u.cxf!.value === 1 && this.useRuns && this.target === this.comp;
    u.runs!.value = this.runs;
  }

  /** The paint uniforms of a gradient fill: its ramp under `cx` (gradient.ts) and the map to the gradient square. */
  private paintGradient(u: Record<string, THREE.IUniform>, p: GradientPaint, m: Matrix, cx: ColorTransform | undefined) {
    const inv = invert(mul(m, gradientMatrix(p.matrix, p.spread)));
    if (!inv || !p.stops.length) { this.solid(u, p.stops[p.stops.length - 1]?.color ?? [0, 0, 0, 0], cx); return; }
    const focal = p.type === 'focal' ? p.focal : 0;
    u.kind!.value = p.type === 'linear' ? 1 : plainRadial(p.type, p.spread, focal) ? 2 : 3;
    u.tex!.value = this.textures.ramp(p.stops, p.linearRgb, cx);
    u.spread!.value = SPREADS.indexOf(p.spread);
    u.focal!.value = focalPoint(focal);
    this.setInv(u, inv, 1 / GRADIENT_HALF);
  }

  private setInv(u: Record<string, THREE.IUniform>, i: Matrix, k: number) {
    (u.inv!.value as THREE.Matrix3).set(i.a * k, i.c * k, i.tx * k, i.b * k, i.d * k, i.ty * k, 0, 0, 1);
  }

  /** An embedded video: the decoded frame of its place ratio (video.ts) on its rectangle, 20 twips a video px. */
  private video(v: DocVideo, inst: Instance | null, m: Matrix, cx: ColorTransform | undefined) {
    if (this.plan) return;
    const f = this.media.videos.get(v.id)?.at(inst?.ratio ?? 0);
    if (!f) return;
    const tex = this.textures.video(v.id, f);
    const w = f.displayWidth, h = f.displayHeight;
    const rect: Box = [0, 0, v.width * 20, v.height * 20];
    const paint: Paint = { type: 'texture', tex, w, h, matrix: { a: (v.width * 20) / w, b: 0, c: 0, d: (v.height * 20) / h, tx: 0, ty: 0 }, smooth: v.smoothing };
    this.fillPath(`v${v.id}`, 0, () => [rectPath(rect)], m, 0, paint, cx);
  }

  // ------------------------------------------------------------ masks

  /** Opens a mask: the stencil count goes up by 1 inside the union of its fills (each the samples that it covers). */
  private pushMask(inst: Instance, m: Matrix) {
    if (this.dry) return;
    if (this.plan) {
      eachMaskFill(
        this.player, inst, m, inst.char, 1,
        (s, k, gm, r) => this.want(`${s.id}`, k, () => [s.paths[k]!.path, endOf(s, k)], gm, r),
        (font, g, gm) => this.want(`f${font.id}`, g, () => [font.glyphs[g] ?? []], gm, 0),
      );
      return;
    }
    // the open run tests the count before this mask
    this.closeRun();
    const n = this.level;
    if (n >= LEVELS) throw new Error(`swf gpu: more than ${LEVELS} nested masks`);
    // the rectangles of a fill do not overlap: each covered sample at this count goes to count + 1 (a sample that an
    // earlier fill of the mask covered is at count + 1 already and stays)
    const cover = (name: string, i: number, path: () => [PathData, PathData?], gm: Matrix, r: number) => {
      const e = this.scan(name, i, path, gm, r);
      if (!e.s.rects.length) return;
      const up = this.fillMarks.next();
      up.mesh.geometry = e.geo ??= rectGeometry(e.s.rects);
      setMatrix(up.mesh, { a: 1, b: 0, c: 0, d: 1, tx: gm.tx, ty: gm.ty });
      stencil(up.mat, THREE.EqualStencilFunc, n, 0xff, 0xff, THREE.KeepStencilOp, THREE.IncrementStencilOp);
      this.push(up);
    };
    eachMaskFill(
      this.player, inst, m, inst.char, 1,
      (s, k, gm, r) => cover(`${s.id}`, k, () => [s.paths[k]!.path, endOf(s, k)], gm, r),
      (font, g, gm) => cover(`f${font.id}`, g, () => [font.glyphs[g] ?? []], gm, 0),
    );
    this.level = n + 1;
  }

  /** Closes the innermost mask: the count goes back down where it is at the top. */
  private popMask() {
    if (this.dry || this.plan) return;
    const d = this.boxDraw({ a: this.sw + 2 * this.tm, b: 0, c: 0, d: this.sh + 2 * this.tm, tx: -this.tm, ty: -this.tm }, 0);
    stencil(d.mat, THREE.EqualStencilFunc, this.level, LEVELS, LEVELS, THREE.KeepStencilOp, THREE.DecrementStencilOp);
    this.push(d);
    this.level--;
  }

  /** A colourless draw over the box of matrix `bm`, grown by `margin` samples on each side (VERT_BOX); the caller
   *  sets its stencil. */
  private boxDraw(bm: Matrix, margin: number): Draw {
    const d = this.boxes.next();
    d.mesh.geometry = QUAD;
    setMatrix(d.mesh, bm);
    d.u.margin!.value = margin;
    return d;
  }

  // ------------------------------------------------------------ groups and filters

  /** An object with filters or a blend mode: drawn alone into a group target, filtered inside its box, then
   *  composited with its colour transform and blend mode under the open masks. The box can continue into the margin
   *  of the group target, outside the frame. `patches`: the parts of its cached bitmap that Flash Player drew again
   *  at another place, drawn again over the group in order. */
  private group(c: Instance, m: Matrix, cx: ColorTransform | undefined, px: number, nest: number, patches: readonly { m: Matrix; box: Rect }[]) {
    if (this.dry) return;
    if (this.plan) {
      // the fills of the group, with the rows of a group target
      const tm = this.tm;
      this.tm = this.planGm;
      this.content(c.char, c, m, undefined, px, nest + 1);
      this.tm = tm;
      return;
    }
    const b = bounds(this.player, c.char, c, m, px, SS);
    if (!b) return;
    const gm = this.gm, gb = pxBox(b, filterPad(c.filters, px, SS), [-gm, -gm, this.sw + gm, this.sh + gm]);
    if (!gb) return;
    const area = this.area(...gb);
    this.flush();
    const parent = this.target, level = this.level, tm = this.tm, base = this.textBase;
    const g = (this.groups[nest] ??= this.groupTarget(1, true));
    this.clearIn(g, area);
    this.target = g;
    this.tm = gm;
    this.textBase = textOrigin(this.player, c, m, px, b);
    this.level = 0;
    this.content(c.char, c, m, undefined, px, nest + 1);
    this.flush();
    for (const p of patches) {
      // the box of the part in whole px (device samples), cut to the group box: cleared, then drawn again
      const pb = pxBox(box(p.m, p.box), 0, gb);
      if (!pb) continue;
      this.clearIn(g, this.area(...pb));
      this.content(c.char, c, p.m, undefined, px, nest + 1);
      this.flush();
    }
    this.scissor(g, area);
    this.target = parent;
    this.tm = tm;
    this.textBase = base;
    this.level = level;
    const f = c.filters?.length ? this.filters.run(g.texture, c.filters, area, px, true) : { tex: g.texture, inPx: false };
    this.composite(c, f.tex, area, cx, f.inPx);
  }

  /** Composites group texture `tex` (premultiplied) inside `box` (texels of a group target) onto the target with the
   *  colour transform and blend mode of `c`, under the open masks. `inPx`: `tex` is a px target (filters), one texel
   *  for the SS x SS samples of a px. */
  private composite(c: Instance, tex: THREE.Texture, box: THREE.Vector4, cx: ColorTransform | undefined, inPx: boolean) {
    const gm = this.gm, shift = gm - this.tm;
    // only the part on the target: the copy below and the composite need no texel outside it
    const area = new THREE.Vector4(Math.max(box.x, shift), Math.max(box.y, shift), Math.min(box.z, shift + this.sw + 2 * this.tm), Math.min(box.w, shift + this.sh + 2 * this.tm));
    if (area.z <= area.x || area.w <= area.y) return;
    const mode = c.blend !== undefined ? BLEND_MODE[c.blend] ?? 0 : 0;
    const fade = fadeOf(cx), anyCx = !isIdentityCx(cx);
    let dst = tex;
    if (mode !== ADD) {
      const t = this.temp(area, this.target.texture, tex), u = this.compCopyPass.u;
      u.src!.value = this.target.texture;
      u.shift!.value = shift;
      u.grp!.value = tex;
      u.srcDiv!.value = inPx ? SS : 1;
      u.mode!.value = mode;
      u.fade!.value = fade;
      u.cx!.value = anyCx;
      setCx(u, cx);
      this.compCopyPass.render(this.gl, t);
      dst = t.texture;
    }
    const d = this.comps.next();
    d.u.src!.value = tex;
    d.u.srcDiv!.value = inPx ? SS : 1;
    d.u.dst!.value = dst;
    d.u.mode!.value = mode;
    d.u.shift!.value = shift;
    d.u.fade!.value = fade;
    d.u.cx!.value = anyCx;
    setCx(d.u, cx);
    blendFactors(d.mat, mode === ADD ? THREE.OneFactor : THREE.ZeroFactor);
    d.mesh.geometry = QUAD;
    setMatrix(d.mesh, { a: area.z - area.x, b: 0, c: 0, d: area.w - area.y, tx: area.x - gm, ty: this.sh + gm - area.w });
    stencil(d.mat, THREE.EqualStencilFunc, this.level, 0xff, 0, THREE.KeepStencilOp, THREE.KeepStencilOp);
    this.push(d);
    this.flush();
  }

  /** An object with a perspective, under parent matrix `m` (twips to device px): drawn flat, its filters run on the
   *  flat picture, then mapped through its homography (WARP_FRAG) and composited as a group. The flat picture has the
   *  device scale of the stage, as Flash Player draws a 3D object into a bitmap before it maps it: the box of the
   *  object in whole px and 2 px more on each side. A picture larger than the frame draws in tiles of frame size, each
   *  with a margin for its filters. */
  private perspGroup(c: Instance, m: Matrix, cx: ColorTransform | undefined, nest: number) {
    if (this.dry) return;
    if (this.plan) {
      // the fills of each tile of the flat picture, with the rows of a group target and no bitmap places
      const tm = this.tm, rootView = this.rootView;
      for (const t of this.perspLayout(c, m, this.planGm)?.tiles ?? []) {
        this.tm = this.planGm;
        this.rootView = null;
        this.content(c.char, c, t.flat, undefined, t.px, nest + 1);
        this.tm = tm;
        this.rootView = rootView;
      }
      return;
    }
    const gm = this.gm, gh = this.sh + 2 * gm;
    const lay = this.perspLayout(c, m, gm);
    if (!lay) return;
    this.flush();
    const parent = this.target, level = this.level, tm = this.tm;
    const area = this.area(lay.x0, lay.y0, lay.x1, lay.y1);
    const acc = this.temp(area);
    this.clear(acc, [0, 0, 0, 0]);
    this.reserved.push(acc.texture);
    const g = (this.groups[nest] ??= this.groupTarget(1, true));
    for (const t of lay.tiles) {
      const tex = this.flatTile(c, g, new THREE.Vector4(0, gh - (t.ch + 2 * lay.margin), t.cw + 2 * lay.margin, gh), t.flat, t.px, nest);
      this.target = acc;
      this.warp(tex, t.hom, lay.inv, lay.count, [(lay.margin - t.tx) / SS, (lay.margin - t.ty) / SS, gh / SS], area);
    }
    this.reserved.pop();
    this.target = parent;
    this.tm = tm;
    this.level = level;
    this.composite(c, acc.texture, area, cx, false);
  }

  /** The flat picture of perspective group `c` under parent matrix `m`, with group targets of margin `gm`: the box of
   *  the group in the frame (x0..x1, y0..y1 samples), the margin of a tile, the inverse map (frame samples to picture
   *  px), the picture size in px, and the tiles that show in the frame. A tile has the matrix of its objects into the
   *  group target (`flat`, `px` samples per stage px), its place and size in the picture and its homography (the unit
   *  square to device px). Null: nothing to draw. */
  private perspLayout(c: Instance, m: Matrix, gm: number) {
    const h = homMul(m, c.persp!);
    const all = flatBounds(this.player, c);
    // a `sharp` object: the picture holds only the part of it that shows in the frame
    const lb = all && c.sharp ? homVisible(h, all, this.sw, this.sh, SHARP_PAD) : all;
    if (!lb) return null;
    const db = homBox(h, lb);
    if (!db) return null;
    const x0 = Math.max(Math.floor(db.xmin), 0), y0 = Math.max(Math.floor(db.ymin), 0);
    const x1 = Math.min(Math.ceil(db.xmax), this.sw), y1 = Math.min(Math.ceil(db.ymax), this.sh);
    const bw = lb.xmax - lb.xmin, bh = lb.ymax - lb.ymin;
    if (x1 <= x0 || y1 <= y0 || bw <= 0 || bh <= 0) return null;
    // the picture px are SS x SS samples: the edge, the margin and the tiles are whole picture px
    const up = (v: number) => Math.ceil(v / SS) * SS;
    const edge = 2 * SS;
    // at most FLAT_PX texels: a tween can scale an object far beyond the frame. The scale of the stage, not of the
    // parent (a pure scale of twips to samples); inside another flat picture: the scale of that picture. A `sharp`
    // object: the largest scale of its homography, at most SHARP_PX texels
    const sm = this.rootView ?? m;
    const s = c.sharp
      ? Math.min(homScale(h, lb), Math.sqrt(SHARP_PX / (bw * bh)))
      : Math.min(Math.sqrt(Math.abs(sm.a * sm.d - sm.b * sm.c)), Math.sqrt(FLAT_PX / (bw * bh)));
    if (!(s > 0)) return null;
    // the picture starts on a whole picture px, so the points of its fills go to the same samples as in Flash Player
    const ox = Math.floor((lb.xmin * s) / SS) * SS, oy = Math.floor((lb.ymin * s) / SS) * SS;
    const fw = up(lb.xmax * s - ox) + 2 * edge, fh = up(lb.ymax * s - oy) + 2 * edge;
    const margin = up(filterPad(c.filters, s * 20, SS) + 2 * SS);
    // frame samples -> local twips -> picture px
    const hi = homInverse(h);
    if (!hi) return null;
    const pm = homMul({ a: s / SS, b: 0, c: 0, d: s / SS, tx: (edge - ox) / SS, ty: (edge - oy) / SS }, hi);
    const pk = 1 / Math.max(...pm.map(Math.abs));
    // the flat picture draws into the whole group target, margin and all
    const tw = this.sw - 2 * margin + 2 * gm, th = this.sh - 2 * margin + 2 * gm;
    if (tw <= 0 || th <= 0) return null;
    const inv = pm.map((v) => v * pk), count: [number, number] = [fw / SS, fh / SS];
    const tiles: { flat: Matrix; px: number; tx: number; ty: number; cw: number; ch: number; hom: number[] }[] = [];
    for (let ty = 0; ty < fh; ty += th) {
      for (let tx = 0; tx < fw; tx += tw) {
        const cw = Math.min(tw, fw - tx), ch = Math.min(th, fh - ty);
        // this tile: flat px tx..tx+cw, ty..ty+ch, as local twips
        const lx = (tx - edge + ox) / s, ly = (ty - edge + oy) / s, lw = cw / s, lh = ch / s;
        const tb = homBox(h, { xmin: lx, ymin: ly, xmax: lx + lw, ymax: ly + lh });
        if (!tb || tb.xmax < x0 || tb.xmin > x1 || tb.ymax < y0 || tb.ymin > y1) continue;
        // the tile and its margin go to target texels 0..cw + 2 margin (the frame starts at texel gm)
        const flat: Matrix = { a: s, b: 0, c: 0, d: s, tx: margin + edge - tx - ox - gm, ty: margin + edge - ty - oy - gm };
        // the unit square -> the tile in local twips -> device px
        const hom = [h[0]! * lw, h[1]! * lh, h[0]! * lx + h[1]! * ly + h[2]!, h[3]! * lw, h[4]! * lh, h[3]! * lx + h[4]! * ly + h[5]!, h[6]! * lw, h[7]! * lh, h[6]! * lx + h[7]! * ly + h[8]!];
        tiles.push({ flat, px: s * 20, tx, ty, cw, ch, hom });
      }
    }
    return { x0, y0, x1, y1, margin, inv, count, tiles };
  }

  /** Draws the tile `farea` (texels) of the flat picture of `c` into group target `g` under matrix `flat` (`px`:
   *  samples per stage px), runs its filters there and returns the bitmap of the result (a px target). */
  private flatTile(c: Instance, g: THREE.WebGLRenderTarget, farea: THREE.Vector4, flat: Matrix, px: number, nest: number): THREE.Texture {
    this.clearIn(g, farea);
    this.target = g;
    this.tm = this.gm;
    this.level = 0;
    // the objects of the flat picture are not in frame px: no bitmap places
    const rootView = this.rootView;
    this.rootView = null;
    this.content(c.char, c, flat, undefined, px, nest + 1);
    this.rootView = rootView;
    this.flush();
    const f = c.filters?.length ? this.filters.run(g.texture, c.filters, farea, px, true) : { tex: g.texture, inPx: false };
    return f.inPx ? f.tex : this.filters.bitmap(f.tex, farea);
  }

  /** Draws tile bitmap `tex` (a px target) of a flat picture into the target (inside `area`, texels of a group
   *  target) through homography `hom` (the unit square to device px, row-major): WARP_FRAG finds the colour of each px
   *  of the area once, then the tile covers its samples with it. `inv`: frame samples to picture px. `count`: the
   *  picture in px. `tile`: the px of `tex` that holds picture px (0, 0), and the rows of px in `tex`. */
  private warp(tex: THREE.Texture, hom: number[], inv: number[], count: [number, number], tile: [number, number, number], area: THREE.Vector4) {
    const gm = this.gm, u = this.warpPass.u;
    (u.inv!.value as THREE.Matrix3).set(inv[0]!, inv[1]!, inv[2]!, inv[3]!, inv[4]!, inv[5]!, inv[6]!, inv[7]!, inv[8]!);
    (u.origin!.value as THREE.Vector2).set(gm, this.sh + gm);
    (u.count!.value as THREE.Vector2).set(...count);
    (u.tile!.value as THREE.Vector3).set(...tile);
    u.src!.value = tex;
    // the area in whole px: its box can start inside a px
    const a = this.warpArea.set(Math.floor(area.x / SS), Math.floor(area.y / SS), Math.ceil(area.z / SS), Math.ceil(area.w / SS));
    const px = this.pxTemp(a, tex);
    this.warpPass.render(this.gl, px);
    const d = this.warps.next();
    d.mesh.geometry = QUAD;
    (d.u.hom!.value as THREE.Matrix3).set(hom[0]!, hom[1]!, hom[2]!, hom[3]!, hom[4]!, hom[5]!, hom[6]!, hom[7]!, hom[8]!);
    (d.u.size!.value as THREE.Vector2).set(this.sw + 2 * gm, this.sh + 2 * gm);
    d.u.shift!.value = gm;
    d.u.src!.value = px.texture;
    this.pushRaw(d);
    this.flush();
  }

  /** A plain target of the group size (filter passes) whose texture is none of `keep` (and of the open perspective
   *  groups), clipped to `area`. */
  private temp(area: THREE.Vector4, ...keep: THREE.Texture[]): THREE.WebGLRenderTarget {
    let t = this.temps.find((x) => !keep.includes(x.texture) && !this.reserved.includes(x.texture));
    if (!t) { t = this.groupTarget(1, false); this.temps.push(t); }
    this.scissor(t, area);
    return t;
  }

  /** A plain target of the group size in px (filter passes) whose texture is none of `keep`, clipped to `area` (px). */
  private pxTemp(area: THREE.Vector4, ...keep: THREE.Texture[]): THREE.WebGLRenderTarget {
    let t = this.pxTemps.find((x) => !keep.includes(x.texture));
    if (!t) { t = this.groupTarget(SS, false); this.pxTemps.push(t); }
    this.scissor(t, area);
    return t;
  }
}
