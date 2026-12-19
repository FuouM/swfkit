// The textures of the GPU renderer (gpu.ts), made once and kept: bitmaps and their half-size levels, gradient ramps
// and the frames of embedded video.
import * as THREE from 'three';
import type { ColorTransform, Rgba } from './format/doc';
import { byteTexture, nearest } from './gl';
import { gradientRamp, RAMP } from './gradient';
import type { SwfMedia } from './library';
import { rampKey, RAMPS_MAX, Texels } from './texels';

export class Textures {
  /** Bitmap textures by character id and mip level (`id:level`). Level 0 has straight alpha, the others are
   *  premultiplied. */
  private bitmaps = new Map<string, THREE.Texture>();
  /** The bytes of the mip levels and the clear-rim flags. */
  readonly texels: Texels;
  private ramps = new Map<string, THREE.DataTexture>();
  private videos = new Map<number, THREE.Texture>();

  constructor(private readonly media: SwfMedia) {
    this.texels = new Texels(media);
  }

  /** The texture of mip `level` of a bitmap character (level 0: the bitmap). */
  bitmap(id: number, level: number): { tex: THREE.Texture; w: number; h: number } | null {
    const img = this.media.images.get(id) as ImageBitmap | undefined;
    if (!img) return null;
    const w = img.width >> level, h = img.height >> level, key = `${id}:${level}`;
    let t = this.bitmaps.get(key);
    if (!t) {
      t = level === 0 ? nearest(new THREE.Texture(img)) : byteTexture(this.texels.bitmap(id, level)!.data, w, h);
      t.needsUpdate = true;
      this.bitmaps.set(key, t);
    }
    return { tex: t, w, h };
  }

  /** The ramp of a gradient under a colour transform (gradient.ts): 257 x 1 premultiplied colours. */
  ramp(stops: { ratio: number; color: Rgba }[], linearRgb: boolean, cx: ColorTransform | undefined): THREE.DataTexture {
    const key = rampKey(stops, linearRgb, cx);
    let t = this.ramps.get(key);
    if (!t) {
      if (this.ramps.size >= RAMPS_MAX) {
        for (const r of this.ramps.values()) r.dispose();
        this.ramps.clear();
      }
      t = byteTexture(gradientRamp(stops, linearRgb, cx), RAMP, 1);
      this.ramps.set(key, t);
    }
    return t;
  }

  /** The texture of video character `id`, showing frame `f`. */
  video(id: number, f: VideoFrame): THREE.Texture {
    let tex = this.videos.get(id);
    if (!tex) {
      tex = nearest(new THREE.Texture());
      this.videos.set(id, tex);
    }
    if (tex.image !== f) { tex.image = f; tex.needsUpdate = true; }
    return tex;
  }

  dispose() {
    for (const t of [...this.bitmaps.values(), ...this.ramps.values(), ...this.videos.values()]) t.dispose();
    this.texels.clear();
  }
}
