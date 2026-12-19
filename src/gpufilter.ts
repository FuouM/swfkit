// The filters of a group on the GPU (gpu.ts): blur, glow, drop shadow and colour matrix as fullscreen passes inside
// the box of the group. Blur, glow and drop shadow work on the bitmap of the group, as in Flash Player (filter.ts has
// the rules and the same arithmetic in JS): in px targets (one texel a px), and the result goes back to samples.
import * as THREE from 'three';
import type { Filter } from './format/doc';
import { blurs, blurWidth, shadowTaps, strength88 } from './filter';
import { FLASH_GRID as SS } from './geom';
import { FSPass } from './gl';
import { BITMAP_FRAG, BLOCK, BLOCK_FRAG, BOX_FRAG, MATRIX_FRAG, SAMPLES_FRAG, SHADOW_FRAG } from './glsl';

/** The blur radius (px) from which a pass reads blocks of BLOCK px (BLOCK_FRAG): fewer fetches than the block pass
 *  costs. */
const BLOCK_RADIUS = 2 * BLOCK;

/** A plain target, clipped to `area`, whose texture is none of `keep`: of the group size (samples), or of the group
 *  size in px (`area` in px). */
export type TempTarget = (area: THREE.Vector4, ...keep: THREE.Texture[]) => THREE.WebGLRenderTarget;

export class GroupFilters {
  /** Filter kinds that the movie used and that the passes leave out. */
  readonly failed = new Set<string>();
  private bitmapPass = new FSPass(BITMAP_FRAG, { src: { value: null } });
  private samplesPass = new FSPass(SAMPLES_FRAG, { src: { value: null } });
  private boxPass = new FSPass(BOX_FRAG, {
    area: { value: new THREE.Vector4() }, src: { value: null }, blocks: { value: null }, useBlocks: { value: false },
    dir: { value: new THREE.Vector2() }, width: { value: 1 }, invert: { value: false },
  });
  private blockPass = new FSPass(BLOCK_FRAG, { area: { value: new THREE.Vector4() }, src: { value: null }, dir: { value: new THREE.Vector2() } });
  /** The block sums of a wide blur pass: a half float target of the px target size. */
  private blocks: THREE.WebGLRenderTarget | null = null;
  private shadowPass = new FSPass(SHADOW_FRAG, {
    area: { value: new THREE.Vector4() }, src: { value: null }, blurred: { value: null }, offset: { value: new THREE.Vector2() },
    taps: { value: new THREE.Vector4() }, color: { value: new THREE.Vector4() }, strength: { value: 256 }, mode: { value: 0 },
  });
  private matrixPass = new FSPass(MATRIX_FRAG, { area: { value: new THREE.Vector4() }, src: { value: null }, m: { value: new Array<number>(20).fill(0) } });
  readonly passes = [this.bitmapPass, this.samplesPass, this.blockPass, this.boxPass, this.shadowPass, this.matrixPass];
  /** The area of the group in px. */
  private pxArea = new THREE.Vector4();

  /** `temp`: sample targets of the group size; `pxTemp`: px targets of the group size in px. */
  constructor(private readonly gl: THREE.WebGLRenderer, private readonly temp: TempTarget, private readonly pxTemp: TempTarget) {}

  /** The bitmap of sample texture `tex` inside `area` (whole px, in samples): each px the mean of its samples in 8
   *  bits, in a px target. */
  bitmap(tex: THREE.Texture, area: THREE.Vector4): THREE.Texture {
    const t = this.pxTemp(this.pxArea.copy(area).divideScalar(SS));
    this.bitmapPass.u.src!.value = tex;
    this.bitmapPass.render(this.gl, t);
    return t.texture;
  }

  /** Runs filter list `list` on a group texture inside `area` (whole px, in samples) and returns the result texture:
   *  samples, or with `pxOk` a px target when the filters made the group a bitmap (`inPx`). `px`: samples per stage px. */
  run(tex: THREE.Texture, list: Filter[], area: THREE.Vector4, px: number, pxOk: boolean): { tex: THREE.Texture; inPx: boolean } {
    const s = px / SS;
    let cur = tex, whole = false;
    /** Makes `cur` a bitmap: whole px of 8 bits, in a px target. */
    const bitmap = () => {
      if (whole) return;
      cur = this.bitmap(cur, area);
      whole = true;
    };
    const pa = this.pxArea.copy(area).divideScalar(SS);
    for (const f of list) {
      switch (f.type) {
        case 'blur':
          bitmap();
          cur = this.blur(cur, blurWidth(f.blurX, s), blurWidth(f.blurY, s), f.passes, false);
          break;
        case 'glow': case 'dropShadow': {
          bitmap();
          const blurred = this.blur(cur, blurWidth(f.blurX, s), blurWidth(f.blurY, s), f.passes, f.inner);
          const t = this.pxTemp(pa, cur, blurred);
          const u = this.shadowPass.u;
          const taps = f.type === 'dropShadow' ? shadowTaps(f.angle, f.distance, s) : shadowTaps(0, 0, s);
          const hide = f.type === 'dropShadow' && f.hideObject;
          (u.area!.value as THREE.Vector4).copy(pa);
          u.src!.value = cur;
          u.blurred!.value = blurred;
          (u.offset!.value as THREE.Vector2).set(taps.ix, taps.iy);
          (u.taps!.value as THREE.Vector4).set(taps.near, taps.left, taps.up, taps.far);
          (u.color!.value as THREE.Vector4).set(f.color[0], f.color[1], f.color[2], f.color[3]);
          u.strength!.value = strength88(f.strength);
          u.mode!.value = f.inner ? (f.knockout || hide ? 4 : 3) : f.knockout ? 1 : hide ? 2 : 0;
          this.shadowPass.render(this.gl, t);
          cur = t.texture;
          break;
        }
        case 'colorMatrix': {
          // on the samples, or on the px once the group is a bitmap
          const t = whole ? this.pxTemp(pa, cur) : this.temp(area, cur);
          const u = this.matrixPass.u;
          (u.area!.value as THREE.Vector4).copy(whole ? pa : area);
          u.src!.value = cur;
          u.m!.value = f.matrix.map((v, i) => (i % 5 === 4 ? v / 255 : v));
          this.matrixPass.render(this.gl, t);
          cur = t.texture;
          break;
        }
        default:
          this.failed.add(f.type);
      }
    }
    if (!whole) return { tex: cur, inPx: false };
    if (pxOk) return { tex: cur, inPx: true };
    const t = this.temp(area, tex);
    this.samplesPass.u.src!.value = cur;
    this.samplesPass.render(this.gl, t);
    return { tex: t.texture, inPx: false };
  }

  /** The box blur of a filter on px bitmap `src` (widths in px): all passes along x, then all passes along y, as
   *  boxBlur of filter.ts. `invert`: the result is the blur of the inverted bitmap (one pass at least). Never
   *  writes `src`. */
  private blur(src: THREE.Texture, wx: number, wy: number, passes: number, invert: boolean): THREE.Texture {
    let cur = src, flip = invert;
    const u = this.boxPass.u;
    (u.area!.value as THREE.Vector4).copy(this.pxArea);
    const pass = (w: number, dx: number, dy: number) => {
      const t = this.pxTemp(this.pxArea, src, cur);
      const wide = (w - 1) / 2 >= BLOCK_RADIUS;
      if (wide) {
        const b = this.blockTarget(t);
        const bu = this.blockPass.u;
        (bu.area!.value as THREE.Vector4).copy(this.pxArea);
        bu.src!.value = cur;
        (bu.dir!.value as THREE.Vector2).set(dx, dy);
        this.blockPass.render(this.gl, b);
        u.blocks!.value = b.texture;
      }
      u.useBlocks!.value = wide;
      u.src!.value = cur;
      (u.dir!.value as THREE.Vector2).set(dx, dy);
      u.width!.value = w;
      u.invert!.value = flip;
      this.boxPass.render(this.gl, t);
      cur = t.texture;
      flip = false;
    };
    if (blurs(wx, wy)) {
      if (blurs(wx, 0)) for (let p = 0; p < passes; p++) pass(wx, 1, 0);
      if (blurs(0, wy)) for (let p = 0; p < passes; p++) pass(wy, 0, 1);
    }
    if (flip) pass(1, 1, 0);
    return cur;
  }

  /** The target of the block sums, of the size of px target `like`, clipped to the area of the filter. */
  private blockTarget(like: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
    let b = this.blocks;
    if (!b || b.width !== like.width || b.height !== like.height) {
      b?.dispose();
      b = this.blocks = new THREE.WebGLRenderTarget(like.width, like.height, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      });
    }
    b.viewport.copy(like.viewport);
    b.scissor.set(this.pxArea.x, this.pxArea.y, this.pxArea.z - this.pxArea.x, this.pxArea.w - this.pxArea.y);
    b.scissorTest = true;
    return b;
  }

  /** Makes and clears the target of the block sums at load, of the size of px target `like`: the first draw into a
   *  new target costs the GPU much time. */
  warmBlocks(like: THREE.WebGLRenderTarget) {
    this.pxArea.set(0, 0, like.width, like.height);
    const b = this.blockTarget(like);
    b.scissorTest = false;
    this.gl.setRenderTarget(b);
    this.gl.clear(true, false, false);
  }

  dispose() {
    this.blocks?.dispose();
    this.blocks = null;
  }
}
