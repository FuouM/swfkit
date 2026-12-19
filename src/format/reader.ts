// A bounded reader for SWF data. SWF files are untrusted input: every read checks its bounds and throws a SwfError,
// never reads past the end and never allocates more than the bytes that are there.

/** An error in the SWF data: truncated, out of range or not a SWF file. */
export class SwfError extends Error {
  override name = 'SwfError';
}

/** A 2x3 affine matrix in twips: x' = a*x + c*y + tx, y' = b*x + d*y + ty. */
export interface Matrix { a: number; b: number; c: number; d: number; tx: number; ty: number }
export const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/** A colour transform: out = clamp(in * mult + add), per channel, in 0..255 units. Mults are 1 = unchanged. */
export interface ColorTransform { rm: number; gm: number; bm: number; am: number; ra: number; ga: number; ba: number; aa: number }

export interface Rect { xmin: number; xmax: number; ymin: number; ymax: number }

/** RGBA, 0..255 each. */
export type Rgba = [number, number, number, number];

export class Reader {
  pos: number;
  private bitPos = 0;
  private bitBuf = 0;

  constructor(readonly bytes: Uint8Array, start = 0, readonly end = bytes.length) {
    if (start < 0 || end > bytes.length || start > end) throw new SwfError(`bad reader range ${start}..${end} of ${bytes.length}`);
    this.pos = start;
  }

  get left(): number { return this.end - this.pos; }

  private need(n: number) {
    if (n < 0 || this.pos + n > this.end) throw new SwfError(`truncated: need ${n} bytes at ${this.pos}, ${this.end - this.pos} left`);
  }

  /** Drops the bits left in the current byte (the next byte-aligned read starts at a new byte). */
  align() { this.bitPos = 0; }

  u8(): number { this.align(); this.need(1); return this.bytes[this.pos++]!; }
  u16(): number { this.align(); this.need(2); const v = this.bytes[this.pos]! | (this.bytes[this.pos + 1]! << 8); this.pos += 2; return v; }
  s16(): number { const v = this.u16(); return v >= 0x8000 ? v - 0x10000 : v; }
  u32(): number {
    this.align(); this.need(4);
    const b = this.bytes, p = this.pos;
    this.pos += 4;
    return (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16)) + b[p + 3]! * 0x1000000;
  }
  s32(): number { const v = this.u32(); return v >= 0x80000000 ? v - 0x100000000 : v; }
  /** 8.8 fixed point. */
  fixed8(): number { return this.s16() / 256; }
  /** 16.16 fixed point. */
  fixed16(): number { return this.s32() / 65536; }
  f32(): number { this.align(); this.need(4); const v = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.pos, 4).getFloat32(0, true); this.pos += 4; return v; }
  f64(): number { this.align(); this.need(8); const v = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.pos, 8).getFloat64(0, true); this.pos += 8; return v; }
  /** Variable length u32 (AS3 and EncodedU32). At most 5 bytes. */
  encU32(): number {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const b = this.u8();
      v += (b & 0x7f) * 2 ** (7 * i);
      if (!(b & 0x80)) return v;
    }
    return v >>> 0;
  }

  bytesN(n: number): Uint8Array {
    this.align(); this.need(n);
    const v = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }
  rest(): Uint8Array { return this.bytesN(this.left); }
  skip(n: number) { this.align(); this.need(n); this.pos += n; }

  /** A null-terminated string, UTF-8 (SWF 6 and later). */
  string(): string {
    this.align();
    const at = this.bytes.indexOf(0, this.pos);
    if (at < 0 || at >= this.end) throw new SwfError(`unterminated string at ${this.pos}`);
    const s = new TextDecoder('utf-8').decode(this.bytes.subarray(this.pos, at));
    this.pos = at + 1;
    return s;
  }

  ub(n: number): number {
    if (n > 32) throw new SwfError(`bit field of ${n} bits`);
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (this.bitPos === 0) {
        this.need(1);
        this.bitBuf = this.bytes[this.pos++]!;
        this.bitPos = 8;
      }
      this.bitPos--;
      v = v * 2 + ((this.bitBuf >> this.bitPos) & 1);
    }
    return v;
  }
  sb(n: number): number {
    if (n === 0) return 0;
    const v = this.ub(n);
    return v >= 2 ** (n - 1) ? v - 2 ** n : v;
  }
  /** 16.16 fixed point in `n` bits. */
  fb(n: number): number { return this.sb(n) / 65536; }
  flag(): boolean { return this.ub(1) === 1; }

  rect(): Rect {
    this.align();
    const n = this.ub(5);
    const r = { xmin: this.sb(n), xmax: this.sb(n), ymin: this.sb(n), ymax: this.sb(n) };
    this.align();
    return r;
  }

  matrix(): Matrix {
    this.align();
    const m = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
    if (this.flag()) { const n = this.ub(5); m.a = this.fb(n); m.d = this.fb(n); }
    if (this.flag()) { const n = this.ub(5); m.b = this.fb(n); m.c = this.fb(n); }
    const n = this.ub(5);
    m.tx = this.sb(n);
    m.ty = this.sb(n);
    this.align();
    return m;
  }

  /** CXFORM (`alpha` false) or CXFORMWITHALPHA. */
  cxform(alpha: boolean): ColorTransform {
    this.align();
    const hasAdd = this.flag(), hasMult = this.flag();
    const n = this.ub(4);
    const t = { rm: 1, gm: 1, bm: 1, am: 1, ra: 0, ga: 0, ba: 0, aa: 0 };
    if (hasMult) { t.rm = this.sb(n) / 256; t.gm = this.sb(n) / 256; t.bm = this.sb(n) / 256; if (alpha) t.am = this.sb(n) / 256; }
    if (hasAdd) { t.ra = this.sb(n); t.ga = this.sb(n); t.ba = this.sb(n); if (alpha) t.aa = this.sb(n); }
    this.align();
    return t;
  }

  rgb(): Rgba { return [this.u8(), this.u8(), this.u8(), 255]; }
  rgba(): Rgba { return [this.u8(), this.u8(), this.u8(), this.u8()]; }
}
