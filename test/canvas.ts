// The parts of OffscreenCanvas and ImageData that the Canvas2D renderer needs, for Bun (it has none): a black fill, and
// px in and out. No text.
class Context {
  constructor(readonly canvas: Canvas) {}
  save() {}
  restore() {}
  beginPath() {}
  rect() {}
  clip() {}
  setTransform() {}
  fillRect() { new Uint32Array(this.canvas.px.buffer).fill(0xff000000); }
  getImageData(x: number, y: number, w: number, h: number) {
    const im = new Image(w, h);
    copy(this.canvas.px, this.canvas.width, x, y, im.data, w, 0, 0, w, h);
    return im;
  }
  putImageData(im: Image, x: number, y: number) { copy(im.data, im.width, 0, 0, this.canvas.px, this.canvas.width, x, y, im.width, im.height); }
  drawImage(from: Canvas, sx: number, sy: number, w: number, h: number, x: number, y: number) {
    copy(from.px, from.width, sx, sy, this.canvas.px, this.canvas.width, x, y, w, h);
  }
}

function copy(from: Uint8ClampedArray, fw: number, fx: number, fy: number, to: Uint8ClampedArray, tw: number, tx: number, ty: number, w: number, h: number) {
  for (let y = 0; y < h; y++) {
    const o = ((fy + y) * fw + fx) * 4;
    to.set(from.subarray(o, o + w * 4), ((ty + y) * tw + tx) * 4);
  }
}

class Canvas {
  private bytes: Uint8ClampedArray<ArrayBuffer> | null = null;
  private readonly context = new Context(this);
  constructor(private w: number, private h: number) {}
  get width() { return this.w; }
  set width(w: number) { this.w = w; this.bytes = null; }
  get height() { return this.h; }
  set height(h: number) { this.h = h; this.bytes = null; }
  get px() { return (this.bytes ??= new Uint8ClampedArray(this.w * this.h * 4)); }
  getContext() { return this.context; }
}

class Image {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(...a: [number, number] | [Uint8ClampedArray, number, number]) {
    [this.data, this.width, this.height] = a.length === 3 ? a : [new Uint8ClampedArray(a[0] * a[1] * 4), ...a];
  }
}

const g = globalThis as Record<string, unknown>;
g['OffscreenCanvas'] ??= Canvas;
g['ImageData'] ??= Image;
