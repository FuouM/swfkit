// The movie list of the web player (`movies/index.json`): one entry per converted movie folder.
import { playRange, type PlayRange, type SwfDoc } from '../../src/format/doc';

export const INDEX_FILE = 'index.json';

export interface MovieEntry {
  /** The folder name under `movies/`. */
  name: string;
  title: string;
  /** Stage size in px. */
  stage: [number, number];
  fps: number;
  /** Root frames. */
  frames: number;
  /** The frames to play (`playRange`). */
  play: PlayRange;
  /** The movie has sound.webm. */
  sound: boolean;
  /** The movie shows embedded video. */
  video: boolean;
}

/** The entry of the movie folder `name` with the document `doc`. */
export function movieEntry(name: string, title: string, doc: SwfDoc): MovieEntry {
  return {
    name, title, stage: [doc.stage.width / 20, doc.stage.height / 20], fps: doc.fps, frames: doc.root.frames.length,
    play: playRange(doc), sound: doc.sound !== undefined, video: doc.video === true,
  };
}
