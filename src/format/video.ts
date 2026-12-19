// Embedded video: DefineVideoStream (the character) and VideoFrame (one compressed frame each, on a timeline).
// A placed video shows the frame that its place ratio names. The importer (swfkit/node/import) wraps the frames in an
// FLV (`toFlv`) for ffmpeg, which encodes one VP9 WebM per stream: browsers decode neither Sorenson H.263 nor VP6.
import { Reader } from './reader.ts';

/** Codec ids of DefineVideoStream. */
export const VIDEO_CODEC: Record<number, string> = { 2: 'h263', 3: 'screen', 4: 'vp6', 5: 'vp6a', 6: 'screen2', 7: 'avc' };

export interface VideoStream {
  kind: 'video';
  id: number;
  /** Frames that the stream claims. */
  frames: number;
  width: number;
  height: number;
  codec: number;
  smoothing: boolean;
  /** Compressed frames by frame number. */
  data: Map<number, Uint8Array>;
}

export function readVideoStream(body: Uint8Array): VideoStream {
  const r = new Reader(body);
  const id = r.u16(), frames = r.u16(), width = r.u16(), height = r.u16();
  const flags = r.u8();
  const codec = r.u8();
  return { kind: 'video', id, frames, width, height, codec, smoothing: !!(flags & 0x01), data: new Map() };
}

/** VideoFrame: the stream id, the frame number and the compressed frame. */
export function readVideoFrame(body: Uint8Array): { stream: number; frame: number; data: Uint8Array } {
  const r = new Reader(body);
  const stream = r.u16(), frame = r.u16();
  return { stream, frame, data: r.rest() };
}

/**
 * The frames of `v` as an FLV file (video only), frame n at n / fps seconds. SWF VP6 packets lack the one-byte size
 * adjustment that FLV VP6 packets start with: it is added as 0.
 */
export function toFlv(v: VideoStream, fps: number): Uint8Array {
  const frames = [...v.data.entries()].sort((a, b) => a[0] - b[0]);
  const vp6 = v.codec === 4 || v.codec === 5;
  let size = 13;
  for (const [, d] of frames) size += 11 + 1 + (vp6 ? 1 : 0) + d.length + 4;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  out.set([0x46, 0x4c, 0x56, 1, 0x01, 0, 0, 0, 9, 0, 0, 0, 0]); // "FLV", v1, video, header size 9, previous tag size 0
  let p = 13;
  for (const [n, d] of frames) {
    const len = 1 + (vp6 ? 1 : 0) + d.length;
    const ms = Math.round((n * 1000) / fps);
    out[p] = 9; // video tag
    out[p + 1] = (len >> 16) & 0xff; out[p + 2] = (len >> 8) & 0xff; out[p + 3] = len & 0xff;
    out[p + 4] = (ms >> 16) & 0xff; out[p + 5] = (ms >> 8) & 0xff; out[p + 6] = ms & 0xff; out[p + 7] = (ms >> 24) & 0xff;
    // stream id 0 (3 bytes) already 0
    p += 11;
    // frame type 1 (the decoders read the real type from the bitstream) and the codec id
    out[p++] = 0x10 | v.codec;
    if (vp6) out[p++] = 0;
    out.set(d, p);
    p += d.length;
    dv.setUint32(p, 11 + len);
    p += 4;
  }
  return out;
}
