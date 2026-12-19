// Reads a Flash movie (.swf) as data and writes it as a movie folder (FORMAT.md): movie.json, PNG bitmaps, WebM video,
// the MP3 stream and the mixed sound. A player reads only the movie folder, never a SWF file, and no ActionScript runs.
// JPEG bitmaps decode with `decodeJpeg` (as Flash Player decodes them). ffmpeg decodes PNG and GIF bitmaps and the
// sound and encodes the video and the mixed sound, from pipes only (no network protocol; an encoded file goes to its
// path).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bitmapFile, decodeJpeg, halfFile, jpegHalf, movieDoc, playRange, readMovie, SOUND_FILE, STREAM_FILE, SwfError, toFlv, unpremultiply, VIDEO_CODEC, videoFile, type Bitmap, type Movie, type PlayRange, type ScriptAction, type SwfDoc } from '../format/index';
import type { Matrix } from '../format/doc';
import { bitmapPlace } from '../bitmap';
import { invert, lerpFill, mul } from '../geom';
import { SwfPlayer, type Instance } from '../play';
import { encodeMix, mixMovie } from './audio';
import { encodePng } from './png';

/** VP9 quality of an imported video stream (lower: better and larger). */
export const VIDEO_CRF = 36;

/** Reads a SWF file; a parse error names the file. */
export function load(file: string): { movie: Movie; bytes: Uint8Array<ArrayBuffer> } {
  if (!existsSync(file)) throw new SwfError(`no file ${file}`);
  const bytes = new Uint8Array(readFileSync(file));
  try {
    return { movie: readMovie(bytes), bytes };
  } catch (e) {
    if (e instanceof SwfError) throw new SwfError(`${path.basename(file)}: ${e.message}`);
    throw e;
  }
}

/** Runs ffmpeg on `input` from stdin with pipe-only I/O and returns stdout. */
function ffmpeg(args: string[], input: Uint8Array, what: string): Uint8Array {
  const p = Bun.spawnSync(['ffmpeg', '-v', 'error', '-nostdin', '-protocol_whitelist', 'pipe', ...args], { stdin: input, stdout: 'pipe', stderr: 'pipe' });
  if (p.exitCode !== 0) throw new SwfError(`ffmpeg could not decode ${what}: ${p.stderr.toString().trim().split('\n').pop()}`);
  return new Uint8Array(p.stdout);
}

/** The bitmap as straight RGBA pixels. JPEG decodes as Flash Player decodes it (`decodeJpeg`); PNG and GIF data
 *  (DefineBitsJPEG2 and up can hold them) decode with ffmpeg. */
export function pixels(b: Bitmap): Uint8Array {
  if (b.format === 'rgba') return b.data;
  const out = b.format === 'jpeg'
    ? decodeJpeg(b.data, `bitmap ${b.id}`).rgba
    : ffmpeg(['-f', b.format === 'png' ? 'png_pipe' : 'gif', '-i', 'pipe:0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], b.data, `bitmap ${b.id}`);
  if (out.length !== b.width * b.height * 4) throw new SwfError(`bitmap ${b.id}: decoded ${out.length} bytes, expected ${b.width}x${b.height} RGBA`);
  if (b.alpha) {
    for (let i = 0; i < b.alpha.length; i++) out[i * 4 + 3] = b.alpha[i]!;
    unpremultiply(out);
  }
  return out;
}

export interface SwfInfo {
  file: string;
  swfVersion: number;
  stage: [number, number];
  fps: number;
  frames: number;
  seconds: number;
  characters: Record<string, number>;
  stream?: { codec: number; rate: number; stereo: boolean; firstFrame: number; latencySeek: number; bytes: number };
  /** Sprites with streamed sound: id and the frames of the sprite. */
  spriteStreams: [number, number][];
  /** Embedded video streams. A movie with video is not truly moddable: the video is pixels, not shapes. */
  video: { id: number; codec: string; width: number; height: number; frames: number; bytes: number }[];
  play: PlayRange;
  labels: [number, string][];
  scripts: { char: number; class: string; frame: number; actions: string; opaque: boolean }[];
  skipped: Record<string, number>;
  warnings: string[];
}

/** A script action as text: `mc.gotoAndPlay("on")`, `random(3) == 0 ? (...) : (...)`. */
function actionText(a: ScriptAction): string {
  if (a.call === 'random') return `random(${a.n}) == ${a.eq} ? (${a.hit.map(actionText).join('; ')}) : (${a.miss.map(actionText).join('; ')})`;
  if (a.call === 'visible') return `_visible = ${a.value}`;
  return `${a.target ? `${a.target}.` : ''}${a.call}(${a.frame === undefined ? '' : JSON.stringify(a.frame)})`;
}

/** A summary of a SWF for the human and for agents. */
export function swfInfo(file: string): SwfInfo {
  const { movie } = load(file);
  const doc = movieDoc(movie, { file: path.basename(file), sha256: '' });
  const characters: Record<string, number> = {};
  for (const c of movie.characters.values()) characters[c.kind] = (characters[c.kind] ?? 0) + 1;
  const s = movie.stream;
  return {
    file: path.basename(file),
    swfVersion: movie.version,
    stage: [movie.stage.width / 20, movie.stage.height / 20],
    fps: movie.fps,
    frames: movie.root.frames.length,
    seconds: movie.root.frames.length / movie.fps,
    characters,
    ...(s ? { stream: { codec: s.format.codec, rate: s.format.rate, stereo: s.format.stereo, firstFrame: s.firstFrame, latencySeek: s.latencySeek, bytes: s.data.length } } : {}),
    spriteStreams: [...movie.streams.keys()].map((id) => { const c = movie.characters.get(id); return [id, c?.kind === 'sprite' ? c.timeline.frames.length : 0]; }),
    video: [...movie.characters.values()].flatMap((c) => (c.kind === 'video' && c.data.size
      ? [{ id: c.id, codec: VIDEO_CODEC[c.codec] ?? `codec ${c.codec}`, width: c.width, height: c.height, frames: c.data.size, bytes: [...c.data.values()].reduce((n, d) => n + d.length, 0) }]
      : [])),
    play: playRange(doc),
    labels: movie.root.frames.flatMap((f, i) => (f.label ? [[i, f.label] as [number, string]] : [])),
    scripts: Object.entries(doc.scripts).flatMap(([id, list]) => list.map((x) => ({
      char: Number(id), class: doc.symbols[Number(id)] ?? '', frame: x.frame,
      actions: x.actions.map(actionText).join('; '),
      opaque: x.opaque,
    }))),
    skipped: movie.skipped,
    warnings: movie.warnings,
  };
}

/** The mip level at which each bitmap is first drawn when `player` plays its frames in order, at stage scale (a
 *  device px a stage px), by bitmap id. Flash Player makes the half-size bitmap of a JPEG by decoding the JPEG at half
 *  size only when the full bitmap is not decoded yet, and keeps it: a JPEG first drawn at level 1 or
 *  under has that decode (`DocBitmap.half`), one first drawn at level 0 has the half of the full bitmap. Bitmap fills
 *  of shapes and morph shapes. */
export function firstLevels(player: SwfPlayer): Map<number, number> {
  const doc = player.doc, first = new Map<number, number>();
  const walk = (inst: Instance, m: Matrix) => {
    for (const c of inst.children.values()) {
      const cm = mul(m, c.matrix), ch = doc.characters[c.char];
      if (ch?.kind === 'shape' || ch?.kind === 'morph') {
        const fills = ch.kind === 'morph' ? ch.fills.map((s) => lerpFill(s.start, s.end, c.ratio / 65535)) : ch.fills;
        for (const f of fills) {
          const b = f.type === 'bitmap' ? doc.characters[f.bitmap] : undefined;
          if (f.type !== 'bitmap' || b?.kind !== 'bitmap' || first.has(b.id)) continue;
          const inv = invert(mul(cm, f.matrix));
          if (inv) first.set(b.id, bitmapPlace(inv, 1, b.width, b.height, f.smooth).level);
        }
      }
      if (c.children.size) walk(c, cm);
    }
  };
  for (let t = player.from; t <= player.to; t++) walk(player.at(t), { a: 1 / 20, b: 0, c: 0, d: 1 / 20, tx: 0, ty: 0 });
  return first;
}

export interface SwfImport { dir: string; doc: SwfDoc; bitmaps: number; videos: number; sound: boolean; bytes: number }

/**
 * Writes the movie folder `dir`: movie.json, bitmaps/<id>.png, video/<id>.webm (each embedded video stream as VP9 at
 * quality `crf`), stream.mp3 and sound.webm (the mixed sound of the frames to play, as Opus). The folder is replaced as
 * a whole.
 */
export function importSwf(file: string, dir: string, crf = VIDEO_CRF): SwfImport {
  const { movie, bytes } = load(file);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const doc = movieDoc(movie, { file: path.basename(file), sha256 });
  // a JPEG first drawn under its size gets the half-size decode of Flash Player (`DocBitmap.half`)
  const first = firstLevels(new SwfPlayer(doc));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(dir, 'bitmaps'), { recursive: true });
  let written = 0, count = 0, videos = 0;
  for (const c of movie.characters.values()) {
    if (c.kind === 'bitmap') {
      const png = encodePng({ width: c.width, height: c.height, data: pixels(c) });
      writeFileSync(path.join(dir, bitmapFile(c.id)), png);
      written += png.length;
      if (jpegHalf(c) && (first.get(c.id) ?? 0) > 0) {
        const half = decodeJpeg(c.data, `bitmap ${c.id}`, 2);
        const hpng = encodePng({ width: half.width, height: half.height, data: half.rgba });
        writeFileSync(path.join(dir, halfFile(c.id)), hpng);
        written += hpng.length;
        const dc = doc.characters[c.id];
        if (dc?.kind === 'bitmap') dc.half = true;
      }
      count++;
    } else if (c.kind === 'video' && c.data.size) {
      if (!VIDEO_CODEC[c.codec] || c.codec === 7) throw new SwfError(`video ${c.id}: codec ${c.codec} is not supported`);
      const out = path.join(dir, videoFile(c.id));
      mkdirSync(path.dirname(out), { recursive: true });
      const p = Bun.spawnSync(['ffmpeg', '-y', '-v', 'error', '-nostdin', '-protocol_whitelist', 'pipe,file', '-f', 'flv', '-i', 'pipe:0', '-an',
        '-c:v', 'libvpx-vp9', '-crf', String(crf), '-b:v', '0', '-row-mt', '1', '-cpu-used', '4', '-g', String(Math.max(1, Math.round(movie.fps))),
        '-pix_fmt', 'yuv420p', '-fps_mode', 'passthrough', '-f', 'webm', out], { stdin: toFlv(c, movie.fps), stdout: 'ignore', stderr: 'pipe' });
      if (p.exitCode !== 0) throw new SwfError(`video ${c.id}: ffmpeg: ${p.stderr.toString().trim().split('\n').pop()}`);
      written += Bun.file(out).size;
      videos++;
    }
  }
  if (movie.stream?.data.length) {
    if (movie.stream.format.codec !== 2) throw new SwfError(`streamed sound codec ${movie.stream.format.codec} is not MP3: not supported yet`);
    writeFileSync(path.join(dir, STREAM_FILE), movie.stream.data);
    written += movie.stream.data.length;
  }
  const range = playRange(doc);
  const mix = mixMovie(movie, doc, range.from, range.to, range.frames);
  if (mix.streams + mix.events) {
    const out = path.join(dir, SOUND_FILE);
    encodeMix(mix, out, ['-c:a', 'libopus', '-b:a', '96k']);
    doc.sound = range;
    written += Bun.file(out).size;
  }
  const json = JSON.stringify(doc);
  writeFileSync(path.join(dir, 'movie.json'), json);
  written += json.length;
  return { dir, doc, bitmaps: count, videos, sound: doc.sound !== undefined, bytes: written };
}
