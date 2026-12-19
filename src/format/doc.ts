// The movie document: what `importSwf` (swfkit/node/import) writes to the movie.json of a movie folder and what the
// player and the renderers read. It is plain JSON (no SWF bytes): the renderers never parse a SWF file. Next to it:
// bitmaps as PNG files (bitmaps/<id>.png), embedded video as VP9 WebM files (video/<id>.webm), the root's streamed
// sound as an MP3 file (stream.mp3) and the mixed sound of the frames to play as Opus in WebM (sound.webm).
import type { Rgba } from './reader.ts';
import type { MorphShape, Shape } from './shape.ts';
import type { EditText, Font, StaticText } from './text.ts';
import type { Button, SoundFormat, Sprite, Timeline } from './timeline.ts';
import type { FrameScript } from './abc.ts';
import type { Motion, Projection } from './motion.ts';

// the engine imports the model types from this module (it has no Node imports)
export type { ColorTransform, Matrix, Rect, Rgba } from './reader.ts';
export type { Cap, DrawPath, FillStyle, GradientStop, Join, LineStyle, MorphShape, PathData, Shape, Spread } from './shape.ts';
export type { Csm, EditText, Font, StaticText, TextRun } from './text.ts';
export type { BlendMode, Button, ButtonRecord, Filter, Frame, PlaceOp, RemoveOp, SoundFormat, Sprite, Timeline } from './timeline.ts';
export type { FrameScript, ScriptAction } from './abc.ts';
export type { Motion, Projection } from './motion.ts';

export const DOC_VERSION = 1;

/** `opaque`: every px has alpha 255 (known for JPEG and lossless data, not for PNG or GIF data). `half`: the folder
 *  also holds the JPEG decoded at half size (`halfFile`), as Flash Player makes its half-size bitmap. */
export interface DocBitmap { kind: 'bitmap'; id: number; width: number; height: number; file: string; opaque?: true; half?: true }
export interface DocSound { kind: 'sound'; id: number; format: SoundFormat; samples: number }
/** An embedded video stream: a VP9 WebM file of its frames (frame n at n / fps s). A placed video shows the frame that
 *  its place ratio names. */
export interface DocVideo { kind: 'video'; id: number; width: number; height: number; frames: number; smoothing: boolean; file: string }

export type DocCharacter = Shape | MorphShape | Font | StaticText | EditText | Sprite | Button | DocBitmap | DocSound | DocVideo;

export interface SwfDoc {
  v: typeof DOC_VERSION;
  /** The SWF file name and its SHA-256. */
  source: { file: string; sha256: string };
  swfVersion: number;
  /** Stage in twips (1/20 px). */
  stage: { x: number; y: number; width: number; height: number };
  fps: number;
  frameCount: number;
  background: Rgba;
  /** By character id. */
  characters: Record<number, DocCharacter>;
  root: Timeline;
  stream?: { file: string; format: SoundFormat; latencySeek: number; firstFrame: number; blockFrames: number };
  /** Frame scripts by character id (0 = the root), read statically. `code` is kept only for opaque scripts. */
  scripts: Record<number, FrameScript[]>;
  /** AS3 class name by character id. */
  symbols: Record<number, string>;
  skipped: Record<string, number>;
  warnings: string[];
  /** The movie shows embedded video: those parts are pixels, not shapes, and cannot be edited as art. */
  video?: boolean;
  /** The frames that sound.webm covers (the frames to play when the movie was imported); absent: the movie is silent. */
  sound?: PlayRange;
  /** fl.motion tweens by timeline character id (0 = the root), read statically from the class constructors. */
  motions?: Record<number, Motion[]>;
  /** The perspective projection of the root, when a script sets one (Flash's default: fov 55, the stage centre). */
  projection?: Projection;
}

/** File name of a bitmap in the movie folder. */
export const bitmapFile = (id: number) => `bitmaps/${id}.png`;
/** File name of the half-size decode of a JPEG bitmap (`DocBitmap.half`). */
export const halfFile = (id: number) => `bitmaps/${id}.half.png`;
/** File name of an embedded video stream in the movie folder. */
export const videoFile = (id: number) => `video/${id}.webm`;
export const STREAM_FILE = 'stream.mp3';
/** The mixed sound of the frames to play (every stream and event sound, as the movie plays them). */
export const SOUND_FILE = 'sound.webm';

/** The frames to play: root frames `from`..`to`, as `frames` video frames (more than `to - from + 1` when the root
 *  holds on `to` while a clip on it plays the movie). */
export interface PlayRange { from: number; to: number; frames: number }

/** Frames with a root `stop()`, sorted. */
function rootStops(doc: SwfDoc): number[] {
  return (doc.scripts[0] ?? []).filter((s) => s.actions.some((a) => a.call === 'stop' && a.target === '')).map((s) => s.frame).sort((a, b) => a - b);
}

/** The sprites on the root display list at frame `f`. */
function spritesAt(doc: SwfDoc, f: number): number[] {
  const chars = new Map<number, number>();
  for (let k = 0; k <= f && k < doc.root.frames.length; k++) {
    for (const o of doc.root.frames[k]!.ops) {
      if (o.op === 'remove') chars.delete(o.depth);
      else if (o.char !== undefined) chars.set(o.depth, o.char);
    }
  }
  return [...chars.values()].filter((c) => doc.characters[c]?.kind === 'sprite');
}

/**
 * The frames to play as a video. Title, preloader and menu frames each wait for a click with a root `stop()`, so the
 * movie is the longest run of root frames between two root stops (or the first or the last frame). Some movies stop
 * the root on one frame and play the whole movie in a clip there (a menu with a play button before it): when a clip on
 * a stop frame has more frames than the longest run, the root holds on that frame for the clip's length. 0-based,
 * inclusive.
 */
export function playRange(doc: SwfDoc): PlayRange {
  const stops = rootStops(doc);
  const last = doc.root.frames.length - 1;
  let best: PlayRange = { from: 0, to: stops[0] ?? last, frames: (stops[0] ?? last) + 1 };
  for (const s of stops) {
    const from = s + 1;
    if (from > last) break;
    const to = stops.find((f) => f >= from) ?? last;
    if (to - from + 1 > best.frames) best = { from, to, frames: to - from + 1 };
  }
  for (const s of stops) {
    for (const c of spritesAt(doc, s)) {
      const sp = doc.characters[c];
      const n = sp?.kind === 'sprite' ? sp.timeline.frames.length : 0;
      if (n > best.frames) best = { from: s, to: s, frames: n };
    }
  }
  return best;
}
