// Render of a movie to a video file in the browser: WebCodecs encode the frames and the sound, mediabunny writes the
// MP4. The player draws each frame (with the renderer, the size and the mods that are on) and gives its canvas.
// With the File System Access API (Chrome, Edge) the file goes to disk while it grows. Other browsers keep the file in
// memory and download it at the end.
import type { Target } from 'mediabunny';

declare global {
  interface Window {
    showSaveFilePicker?: (options: {
      suggestedName: string;
      types: { description: string; accept: Record<string, string[]> }[];
    }) => Promise<FileSystemFileHandle>;
  }
}

/** The sample rate of the sound of a render (Hz). */
const RATE = 48000;

export interface RenderJob {
  /** The frames of the video. */
  frames: number;
  fps: number;
  width: number;
  height: number;
  /** The URL of the sound of the movie. Null: a video without sound. */
  sound: string | null;
  /** Draws frame `i` (0 is the first frame to play) and gives the canvas that shows it. */
  frame: (i: number) => Promise<HTMLCanvasElement>;
  /** Called after each frame. */
  progress: (done: number) => void;
  signal: AbortSignal;
}

/** Where the file goes. Ask for it in the click that starts the render: the save dialog needs a user gesture. */
export interface RenderFile { name: string; handle: FileSystemFileHandle | null }

/** Asks for the file of the render. Null: the user closed the save dialog. */
export async function pickRenderFile(name: string): Promise<RenderFile | null> {
  if (!window.showSaveFilePicker) return { name, handle: null };
  try {
    const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }] });
    return { name, handle };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
}

/** The sound of the movie from its start, `seconds` long (shorter when the sound ends first). */
async function loadSound(url: string, seconds: number): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No sound at ${url} (HTTP ${res.status})`);
  const all = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await res.arrayBuffer());
  const length = Math.min(all.length, Math.round(seconds * all.sampleRate));
  const cut = new AudioBuffer({ length, numberOfChannels: all.numberOfChannels, sampleRate: all.sampleRate });
  for (let c = 0; c < all.numberOfChannels; c++) cut.copyToChannel(all.getChannelData(c).subarray(0, length), c);
  return cut;
}

/** Renders the job into `file`. Resolves when the file is complete. An abort stops the render and leaves no file
 *  in memory (a file on disk keeps the part written so far). */
export async function renderVideo(job: RenderJob, file: RenderFile): Promise<void> {
  // loaded here: most visits of the page render no video
  const {
    AudioBufferSource, BufferTarget, Mp4OutputFormat, Output, Quality, StreamTarget, VideoSample, VideoSampleSource,
    getFirstEncodableAudioCodec, getFirstEncodableVideoCodec,
  } = await import('mediabunny');
  const QUALITY = new Quality('high'), format = new Mp4OutputFormat();
  const size = { width: job.width, height: job.height, quality: QUALITY };
  const vcodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { ...size, frameRate: job.fps });
  if (!vcodec) throw new Error(`The browser cannot encode ${job.width}\u00d7${job.height} video for MP4`);
  const sound = job.sound ? await loadSound(job.sound, job.frames / job.fps) : null;
  const acodec = sound
    ? await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), { numberOfChannels: sound.numberOfChannels, sampleRate: sound.sampleRate, quality: QUALITY })
    : null;
  if (sound && !acodec) throw new Error('The browser cannot encode sound for MP4');

  const writable = file.handle ? await file.handle.createWritable() : null;
  const buffer = writable ? null : new BufferTarget();
  const target: Target = writable ? new StreamTarget(writable, { chunked: true }) : buffer!;
  const output = new Output({ format, target });
  const video = new VideoSampleSource({ codec: vcodec, quality: QUALITY });
  output.addVideoTrack(video, { frameRate: job.fps });
  const audio = sound && acodec ? new AudioBufferSource({ codec: acodec, quality: QUALITY }) : null;
  if (audio) output.addAudioTrack(audio);
  try {
    await output.start();
    if (audio && sound) {
      await audio.add(sound);
      audio.close();
    }
    for (let i = 0; i < job.frames; i++) {
      job.signal.throwIfAborted();
      const canvas = await job.frame(i);
      // the sample takes the picture of the canvas now: the WebGL canvas keeps no frame after the task
      const sample = new VideoSample(canvas, { timestamp: i / job.fps, duration: 1 / job.fps });
      try { await video.add(sample); } finally { sample.close(); }
      job.progress(i + 1);
    }
    job.signal.throwIfAborted();
    video.close();
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw e;
  }
  if (buffer?.buffer) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buffer.buffer], { type: 'video/mp4' }));
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
}
