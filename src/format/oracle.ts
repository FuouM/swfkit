// The record of the oracle (`captureOracle` of swfkit/node/oracle): the frames that Adobe Flash Player drew for a movie,
// to compare with the renderers.

/** The folder (under the root of the host project) of the Flash Player frames of movie `name`: `<tick>.png` and
 *  `oracle.json`. */
export const oracleDir = (name: string) => `out/swf-oracle/${name}`;
export const ORACLE_FILE = 'oracle.json';

/** One frame that Adobe Flash Player drew. */
export interface OracleFrame {
  /** Frames since the movie loaded (the tick of the swfkit players). */
  tick: number;
  /** Flash Player's clock (getTimer, ms) when it drew the frame: a step much longer than 1000 / fps shows a late frame. */
  ms: number;
  /** The root frame (1-based) of an AS3 movie; -1 for an AS1/AS2 movie (AS3 cannot read it). */
  frame: number;
}

/** The record of an oracle run. */
export interface SwfOracle {
  file: string;
  /** The file name of the Flash Player program. */
  player: string;
  stage: [number, number];
  fps: number;
  /** The first and the last tick written. */
  from: number;
  to: number;
  frames: OracleFrame[];
  /** Frame px per stage px, when not 1. */
  scale?: number;
}
