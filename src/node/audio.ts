// The sound of a Flash movie as the movie plays it: the streamed sound of the root and of every clip (a stream plays
// while its timeline moves forward, one frame of sound per frame), and the event sounds that frames start and stop.
// The mixer walks the display list tick by tick with the player (swfkit/play), so clips that loop, jump or stop sound
// as they do in Flash. ffmpeg decodes each sound from a pipe and encodes the mix; nothing of the movie runs.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { movieDoc, playRange, SwfError, type Movie, type SoundFormat } from '../format/index';
import type { SwfDoc } from '../format/doc';
import { clipPlayback, SwfPlayer, type Instance } from '../play';

/** Output sample rate (stereo, float). */
export const MIX_RATE = 44100;

/** Decodes a sound to interleaved stereo float samples at MIX_RATE; null for a codec that swfkit does not decode. */
function decode(data: Uint8Array, f: SoundFormat, what: string): Float32Array | null {
  const input = f.codec === 2 ? ['-f', 'mp3']
    : f.codec === 0 || f.codec === 3 ? ['-f', f.bits16 ? 's16le' : 'u8', '-ar', String(f.rate), '-ac', f.stereo ? '2' : '1']
      : null;
  if (!input) return null;
  const p = Bun.spawnSync(['ffmpeg', '-v', 'error', '-nostdin', '-protocol_whitelist', 'pipe', ...input, '-i', 'pipe:0', '-f', 'f32le', '-ar', String(MIX_RATE), '-ac', '2', 'pipe:1'], { stdin: data, stdout: 'pipe', stderr: 'pipe' });
  if (p.exitCode !== 0) throw new SwfError(`ffmpeg could not decode ${what}: ${p.stderr.toString().trim().split('\n').pop()}`);
  const b = new Uint8Array(p.stdout);
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2);
}

const CODEC: Record<number, string> = { 0: 'raw', 1: 'ADPCM', 2: 'MP3', 3: 'raw', 4: 'Nellymoser', 5: 'Nellymoser', 6: 'Nellymoser', 11: 'Speex' };

/** A streamed sound decoded: samples, and the stream frame of sample 0 (MP3 decoder latency cut). */
interface Stream { pcm: Float32Array; firstFrame: number; skip: number }

interface Voice { pcm: Float32Array; at: number; end: number; id: number }

export interface SwfMix { pcm: Float32Array; streams: number; events: number; warnings: string[] }

/**
 * Mixes the sound of the ticks `ticks` of `player` (output frame k shows tick `ticks[k]`) at `fps`. `movie` gives the
 * sound data, `doc` the timelines.
 */
export function mixSwf(movie: Movie, doc: SwfDoc, player: SwfPlayer, ticks: number[], fps: number): SwfMix {
  const warnings: string[] = [];
  const unsupported = new Set<string>();
  const streams = new Map<number, Stream | null>();
  const sounds = new Map<number, Float32Array | null>();
  const streamOf = (char: number): Stream | null => {
    if (streams.has(char)) return streams.get(char)!;
    const s = char === 0 ? movie.stream : movie.streams.get(char);
    let out: Stream | null = null;
    if (s?.data.length) {
      const pcm = decode(s.data, s.format, char ? `the stream of sprite ${char}` : 'the root stream');
      if (pcm) out = { pcm, firstFrame: s.firstFrame, skip: Math.round((s.latencySeek / s.format.rate) * MIX_RATE) };
      else unsupported.add(CODEC[s.format.codec] ?? `codec ${s.format.codec}`);
    }
    streams.set(char, out);
    return out;
  };
  const soundOf = (id: number): Float32Array | null => {
    if (sounds.has(id)) return sounds.get(id)!;
    const c = movie.characters.get(id);
    let out: Float32Array | null = null;
    if (c?.kind === 'sound') {
      out = decode(c.data, c.format, `sound ${id}`);
      if (!out) unsupported.add(CODEC[c.format.codec] ?? `codec ${c.format.codec}`);
    }
    sounds.set(id, out);
    return out;
  };
  const at = (k: number) => Math.round((k / fps) * MIX_RATE);
  const total = at(ticks.length);
  const pcm = new Float32Array(total * 2);
  const voices: Voice[] = [];
  let seen = new Map<string, number>();
  const played = new Set<number>();

  ticks.forEach((tick, k) => {
    const o0 = at(k), o1 = at(k + 1);
    const next = new Map<string, number>();
    const visit = (i: Instance, path: string) => {
      const c = doc.characters[i.char];
      const tl = i.char === 0 ? doc.root : c?.kind === 'sprite' ? c.timeline : null;
      if (!tl) return;
      next.set(path, i.frame);
      const last = seen.get(path);
      if (last !== i.frame) {
        // a frame entered: its stream block plays, its event sounds start or stop
        const s = streamOf(i.char);
        if (s && i.frame >= s.firstFrame) {
          const from = s.skip + Math.round(((i.frame - s.firstFrame) / fps) * MIX_RATE);
          for (let n = 0; n < o1 - o0; n++) {
            const src = (from + n) * 2, dst = (o0 + n) * 2;
            if (src + 1 >= s.pcm.length) break;
            pcm[dst] += s.pcm[src]!;
            pcm[dst + 1] += s.pcm[src + 1]!;
          }
          played.add(i.char);
        }
        for (const st of tl.frames[i.frame]?.sounds ?? []) {
          if (st.stop) { for (const v of voices) if (v.id === st.sound && v.end > o0) v.end = o0; continue; }
          if (st.noMultiple && voices.some((v) => v.id === st.sound && v.end > o0)) continue;
          let src = soundOf(st.sound);
          if (!src) continue;
          if (st.inPoint !== undefined || st.outPoint !== undefined) src = src.subarray((st.inPoint ?? 0) * 2, st.outPoint !== undefined ? st.outPoint * 2 : undefined);
          const len = src.length / 2;
          voices.push({ pcm: src, at: o0, end: o0 + len * Math.max(1, st.loops), id: st.sound });
        }
      }
      for (const c of i.children.values()) visit(c, `${path}/${c.depth}:${c.key}:${c.char}`);
    };
    visit(player.at(tick), '');
    seen = next;
  });

  for (const v of voices) {
    const len = v.pcm.length / 2;
    for (let o = v.at; o < Math.min(v.end, total); o++) {
      const s = ((o - v.at) % len) * 2;
      pcm[o * 2] += v.pcm[s]!;
      pcm[o * 2 + 1] += v.pcm[s + 1]!;
    }
  }
  for (const u of unsupported) warnings.push(`${u} sound is not decoded: it is left out of the mix`);
  return { pcm, streams: played.size, events: voices.length, warnings };
}

export interface SwfAudio { out: string; from: number; frames: number; streams: number; events: number; warnings: string[] }

/**
 * Writes the sound of the movie as it plays from root frame `from` (0-based, default: the first frame to play) for
 * `frames` frames (default: to the end of the frames to play; the root stops at `to`), as an audio file (format from
 * the extension, e.g. .wav or .flac): the streamed sound of the root and of every clip and the event sounds, mixed
 * (`mixSwf`). Give this file to Lyric-Sync to make the song folder: song time 0 is then frame `from`.
 */
export function swfAudio(movie: Movie, out: string, from?: number, to?: number, frames?: number): SwfAudio {
  const doc = movieDoc(movie, { file: '', sha256: '' });
  const range = playRange(doc);
  const start = from ?? range.from;
  const n = frames ?? Math.max(1, range.frames - Math.max(0, start - range.from));
  const mix = mixMovie(movie, doc, start, to, n);
  encodeMix(mix, out, []);
  return { out: path.resolve(out), from: start, frames: n, streams: mix.streams, events: mix.events, warnings: mix.warnings };
}

/** The sound of the movie as it plays from root frame `from` for `frames` frames (the root stops at `to`). */
export function mixMovie(movie: Movie, doc: SwfDoc, from: number, to: number | undefined, frames: number): SwfMix {
  const pb = clipPlayback(doc, from, to);
  return mixSwf(movie, doc, pb.player, Array.from({ length: frames }, (_, k) => pb.offset + k), movie.fps);
}

/** Encodes a mix to file `out` (format from the extension, codec from `codec`: ffmpeg arguments). */
export function encodeMix(mix: SwfMix, out: string, codec: string[]) {
  mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const pcm = new Uint8Array(mix.pcm.buffer, mix.pcm.byteOffset, mix.pcm.byteLength);
  const p = Bun.spawnSync(['ffmpeg', '-y', '-v', 'error', '-nostdin', '-protocol_whitelist', 'pipe,file', '-f', 'f32le', '-ar', String(MIX_RATE), '-ac', '2', '-i', 'pipe:0', ...codec, path.resolve(out)], { stdin: pcm, stdout: 'ignore', stderr: 'pipe' });
  if (p.exitCode !== 0) throw new SwfError(`ffmpeg: ${p.stderr.toString().trim().split('\n').pop()}`);
}
