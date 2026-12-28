// The bytes of the bitmaps and gradient ramps of a movie, made once and kept. Both renderers use them: draw.ts reads
// the bytes, gputex.ts makes textures of them.
import type { ColorTransform, Rgba } from './format/doc';
import { clearRim, halfBitmap, premultiply } from './bitmap';
import { gradientRamp } from './gradient';
import type { SwfMedia } from './library';

/** Ramps at most. A morph shape or a colour transform that changes makes a ramp for each frame. */
export const RAMPS_MAX = 1024;

/** The key of the ramp of a gradient under a colour transform. */
export function rampKey(stops: readonly { ratio: number; color: Rgba }[], linearRgb: boolean, cx: ColorTransform | undefined): string {
  return `${linearRgb ? 'l' : 's'}${cx ? [cx.rm, cx.gm, cx.bm, cx.am, cx.ra, cx.ga, cx.ba, cx.aa].join(',') : ''}|${stops.map((s) => `${s.ratio},${s.color.join(',')}`).join(';')}`;
}

/** The straight RGBA bytes of a decoded image (`w` x `h`). An ImageData has them already. */
export function imageBytes(img: CanvasImageSource | ImageData, w: number, h: number): Uint8ClampedArray {
  if ('data' in img) return img.data;
  const cv = new OffscreenCanvas(Math.max(1, w), Math.max(1, h)), ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, Math.max(1, w), Math.max(1, h)).data;
}

/** The texels of the bitmaps of a movie as premultiplied bytes with their half-size levels, the clear-rim flags and
 *  the gradient ramps. */
export class Texels {
  /** The premultiplied bytes of the mip levels of a bitmap, from level 0. */
  private mips = new Map<number, Uint8Array[]>();
  private rims = new Map<number, boolean>();
  private ramps = new Map<string, Uint8Array>();

  constructor(private readonly media: SwfMedia) {}

  /** Mip `level` of a bitmap character (level 0: the bitmap), or null when it is not decoded. Level 1 of a JPEG with
   *  a half-size decode (`DocBitmap.half`) is that decode, as Flash Player makes it while the full bitmap is not
   *  decoded. The levels under it are its halves (bitmap.ts `halfBitmap`). */
  bitmap(id: number, level: number): { data: Uint8Array; w: number; h: number } | null {
    const img = this.media.images.get(id) as ImageBitmap | undefined;
    if (!img) return null;
    let levels = this.mips.get(id);
    if (!levels) {
      levels = [premultiply(imageBytes(img, img.width, img.height))];
      this.mips.set(id, levels);
    }
    while (levels.length <= level) {
      const n = levels.length, half = n === 1 ? this.media.halves?.get(id) : undefined;
      levels.push(half ? premultiply(imageBytes(half, half.width, half.height)) : halfBitmap(levels[n - 1]!, img.width >> (n - 1), img.height >> (n - 1)));
    }
    return { data: levels[level]!, w: img.width >> level, h: img.height >> level };
  }

  /** The clear-rim flag of a bitmap (bitmap.ts `clearRim`), kept per bitmap. */
  clearRim(id: number): boolean {
    let r = this.rims.get(id);
    if (r === undefined) {
      const b = this.bitmap(id, 0);
      r = b !== null && clearRim(b.data, b.w, b.h);
      this.rims.set(id, r);
    }
    return r;
  }

  /** The ramp of a gradient under a colour transform (gradient.ts): 257 premultiplied colours. */
  ramp(stops: { ratio: number; color: Rgba }[], linearRgb: boolean, cx: ColorTransform | undefined): Uint8Array {
    const key = rampKey(stops, linearRgb, cx);
    let t = this.ramps.get(key);
    if (!t) {
      if (this.ramps.size >= RAMPS_MAX) this.ramps.clear();
      t = gradientRamp(stops, linearRgb, cx);
      this.ramps.set(key, t);
    }
    return t;
  }

  /** Lets go of the bytes. */
  clear() {
    this.mips.clear();
    this.rims.clear();
    this.ramps.clear();
  }
}
