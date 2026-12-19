// Embedded video of a converted Flash movie: the VP9 WebM of each stream (swfkit/node/import), decoded with WebCodecs.
// A placed video shows the frame that its place ratio names. Decoding is asynchronous: `load(frames)` decodes the
// frames that a render needs (the scene's `prepare`, which stills and exports await), from the key frame before them
// or on from the last decoded frame, and keeps the newest decoded frames. `at(n)` gives the frame to draw: frame n when
// it is decoded, else the newest decoded frame before it (live playback does not wait).
import type { DocVideo } from './format/doc';

/** One compressed frame of a WebM track. */
export interface WebmFrame { ms: number; key: boolean; data: Uint8Array }

export interface Webm { codec: string; width: number; height: number; frames: WebmFrame[] }

/** A read position in the bytes of an EBML file. */
class Ebml {
  pos = 0;
  constructor(readonly bytes: Uint8Array) {}

  /** A variable-length integer: an element id (`keepMarker`) or a size (-1: unknown, all value bits 1). */
  vint(keepMarker: boolean): number {
    const bytes = this.bytes, b = bytes[this.pos]!;
    let len = 1;
    while (len <= 8 && !(b & (0x80 >> (len - 1)))) len++;
    if (len > 8) throw new Error('webm: bad variable-length integer');
    let v = keepMarker ? b : b & (0xff >> len);
    let ones = (b & (0xff >> len)) === 0xff >> len;
    for (let i = 1; i < len; i++) { v = v * 256 + bytes[this.pos + i]!; if (bytes[this.pos + i] !== 0xff) ones = false; }
    this.pos += len;
    return !keepMarker && ones ? -1 : v;
  }

  /** An unsigned integer that ends at `end`. */
  uint(end: number): number {
    let v = 0;
    while (this.pos < end) v = v * 256 + this.bytes[this.pos++]!;
    return v;
  }
}

/** The fields of a TrackEntry that select the video track. */
interface Track { num: number; type: number; codec: string; width: number; height: number }

/** Reads the children of a TrackEntry (and of its Video element) that end at `end` into `t`. */
function readTrack(r: Ebml, end: number, t: Track) {
  while (r.pos < end) {
    const id = r.vint(true), size = r.vint(false), e = r.pos + size;
    if (id === 0xD7) t.num = r.uint(e);
    else if (id === 0x83) t.type = r.uint(e);
    else if (id === 0x86) { t.codec = new TextDecoder().decode(r.bytes.subarray(r.pos, e)); r.pos = e; }
    else if (id === 0xE0) readTrack(r, e, t);
    else if (id === 0xB0) t.width = r.uint(e);
    else if (id === 0xBA) t.height = r.uint(e);
    else r.pos = e;
  }
}

/** The Block of a BlockGroup that ends at `end`: its bytes from `start` to `end`. A key frame has no
 *  ReferenceBlock. Null for a group without a Block. */
function readBlockGroup(r: Ebml, end: number): { start: number; end: number; key: boolean } | null {
  let ref = false, start = -1, stop = -1;
  while (r.pos < end) {
    const id = r.vint(true), size = r.vint(false), e = r.pos + size;
    if (id === 0xFB) ref = true;
    if (id === 0xA1) { start = r.pos; stop = e; }
    r.pos = e;
  }
  return start >= 0 ? { start, end: stop, key: !ref } : null;
}

/** Reads the first video track of a WebM file (EBML: Segment, Info, Tracks, Clusters of SimpleBlock or BlockGroup). */
export function readWebm(bytes: Uint8Array): Webm {
  const r = new Ebml(bytes);
  const out: Webm = { codec: '', width: 0, height: 0, frames: [] };
  let scale = 1_000_000, track = -1, cluster = 0;
  const block = (end: number, simple: boolean, keyGroup: boolean) => {
    const tn = r.vint(false);
    const rel = ((bytes[r.pos]! << 8) | bytes[r.pos + 1]!) << 16 >> 16;
    const flags = bytes[r.pos + 2]!;
    r.pos += 3;
    if (tn === track) out.frames.push({ ms: ((cluster + rel) * scale) / 1e6, key: simple ? !!(flags & 0x80) : keyGroup, data: bytes.subarray(r.pos, end) });
    r.pos = end;
  };
  const walk = (end: number) => {
    while (r.pos < end) {
      const id = r.vint(true), size = r.vint(false);
      const stop = size < 0 ? end : Math.min(end, r.pos + size);
      switch (id) {
        case 0x18538067: case 0x1654AE6B: case 0x1F43B675: case 0x1549A966: case 0xE0: walk(stop); break; // Segment, Tracks, Cluster, Info, Video
        case 0xAE: { // TrackEntry
          const at = r.pos, t: Track = { num: 0, type: 0, codec: '', width: 0, height: 0 };
          readTrack(r, stop, t);
          if (track < 0 && (t.type === 1 || t.codec.startsWith('V_'))) { track = t.num; out.codec = t.codec; out.width = t.width; out.height = t.height; }
          r.pos = Math.max(r.pos, at, stop);
          break;
        }
        case 0x2AD7B1: scale = r.uint(stop); break; // TimecodeScale
        case 0xE7: cluster = r.uint(stop); break; // Cluster Timecode
        case 0xA3: block(stop, true, false); break; // SimpleBlock
        case 0xA0: { // BlockGroup
          const at = r.pos, g = readBlockGroup(r, stop);
          if (g) { r.pos = g.start; block(g.end, false, g.key); }
          r.pos = Math.max(at, stop);
          break;
        }
        default: r.pos = stop;
      }
    }
  };
  walk(bytes.length);
  if (track < 0) throw new Error('webm: no video track');
  return out;
}

/** WebCodecs codec strings of WebM codec ids. */
const CODECS: Record<string, string> = { V_VP9: 'vp09.00.10.08', V_VP8: 'vp8', V_AV1: 'av01.0.04M.08' };
/** Decoded frames kept: the frames that renders asked for (`load`), the newest first. The decoder hands out frames from
 *  a small pool and stalls while the page holds too many, so every other frame closes at once. */
const KEEP = 6;
/** A decoder that holds frames back gets this long before a flush makes it hand them out. */
const STALL_MS = 200;

/** One embedded video stream: its compressed frames by movie frame number and a WebCodecs decoder. */
export class SwfVideoStream {
  /** The movie frame number of each compressed frame, in order. */
  private ns: number[];
  private chunks: readonly WebmFrame[];
  private decoder: VideoDecoder | null = null;
  /** The index of the next chunk the decoder continues with (-1: it needs a key frame). */
  private next = -1;
  private frames = new Map<number, VideoFrame>();
  private waiting = new Map<number, (() => void)[]>();
  private config: VideoDecoderConfig;
  private queue: Promise<void> = Promise.resolve();

  constructor(readonly doc: DocVideo, webm: Webm, fps: number) {
    const codec = CODECS[webm.codec];
    if (!codec) throw new Error(`swf video ${doc.id}: codec ${webm.codec} is not supported`);
    this.config = { codec, codedWidth: webm.width, codedHeight: webm.height, optimizeForLatency: true };
    this.chunks = webm.frames;
    this.ns = webm.frames.map((f) => Math.round((f.ms * fps) / 1000));
  }

  /** The index of the chunk that frame `n` shows: the last one at or before it (-1 before the first). */
  private indexOf(n: number): number {
    let lo = 0, hi = this.ns.length - 1, at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.ns[mid]! <= n) { at = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return at;
  }

  /** The decoded frame to draw for movie frame `n`: its own, else the newest decoded one before it. */
  at(n: number): VideoFrame | null {
    const i = this.indexOf(n);
    if (i < 0) return null;
    const own = this.frames.get(this.ns[i]!);
    if (own) return own;
    let best: VideoFrame | null = null, bn = -1;
    for (const [k, f] of this.frames) if (k <= n && k > bn) { bn = k; best = f; }
    return best;
  }

  /** Decodes frames `ns` (movie frame numbers) that are not decoded yet, in order. Calls run one after the other (a
   *  decoder reset would drop the frames another call waits for). */
  load(ns: number[]): Promise<void> {
    this.queue = this.queue.then(async () => {
      for (const n of [...ns].sort((a, b) => a - b)) {
        const i = this.indexOf(n);
        if (i < 0 || this.frames.has(this.ns[i]!)) continue;
        await this.decodeTo(i);
      }
    });
    return this.queue;
  }

  private open(): VideoDecoder {
    if (this.decoder && this.decoder.state !== 'closed') return this.decoder;
    this.decoder = new VideoDecoder({
      output: (f) => this.take(f),
      error: (e) => { console.error(`swf video ${this.doc.id}: ${e.message}`); this.next = -1; },
    });
    this.decoder.configure(this.config);
    this.next = -1;
    return this.decoder;
  }

  private take(f: VideoFrame) {
    const n = f.timestamp;
    const wait = this.waiting.get(n);
    if (!wait) { f.close(); return; }
    this.waiting.delete(n);
    const had = this.frames.get(n);
    if (had) { had.close(); this.frames.delete(n); }
    this.frames.set(n, f);
    // keep the frames decoded last (Map order is decode order)
    for (const [k, old] of this.frames) {
      if (this.frames.size <= KEEP) break;
      old.close();
      this.frames.delete(k);
    }
    for (const r of wait) r();
  }

  /** Feeds chunks up to index `i` (from the key frame before it, or on from the last chunk fed) and waits for it. */
  private async decodeTo(i: number) {
    const d = this.open();
    let k = i;
    while (k > 0 && !this.chunks[k]!.key) k--;
    if (!(this.next > k && this.next <= i)) {
      if (this.next !== -1 || d.decodeQueueSize) { d.reset(); d.configure(this.config); }
      this.next = k;
    }
    const n = this.ns[i]!;
    const { promise: done, resolve } = Promise.withResolvers<void>();
    this.waiting.set(n, [...(this.waiting.get(n) ?? []), resolve]);
    for (; this.next <= i; this.next++) {
      const c = this.chunks[this.next]!;
      d.decode(new EncodedVideoChunk({ type: c.key ? 'key' : 'delta', timestamp: this.ns[this.next]!, data: c.data }));
    }
    const stall = setTimeout(() => {
      // the decoder holds frames back until more input comes: a flush hands them out (the next chunk must be a key)
      void d.flush().catch(() => {});
      this.next = -1;
    }, STALL_MS);
    await done;
    clearTimeout(stall);
  }

  dispose() {
    for (const f of this.frames.values()) f.close();
    this.frames.clear();
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
  }
}
