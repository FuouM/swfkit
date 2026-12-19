// The bench contract of swfkit. A bench measures one swfkit module. The host gives what the bench needs (`needs`):
// a WebGL renderer, a Canvas2D context or nothing. bench/run.ts runs the benches that need nothing; a host with a
// browser (for example the pve CLI) runs the others.
import type * as THREE from 'three';

/** What a bench needs from its host. */
export type BenchNeed = 'webgl' | 'canvas2d' | 'none';

/** The frame of a bench that draws. */
export interface FrameEnv {
  /** Frame size, px. */
  width: number;
  height: number;
}

export interface WebGlEnv extends FrameEnv {
  renderer: THREE.WebGLRenderer;
  /** The target that each run draws into, `width` x `height`. */
  target: THREE.WebGLRenderTarget;
}

export interface Canvas2dEnv extends FrameEnv {
  /** The context that each run draws into, `width` x `height`. The host clears it before each run. */
  ctx: CanvasRenderingContext2D;
}

/** The host environment for each need. */
export interface BenchEnvs {
  webgl: WebGlEnv;
  canvas2d: Canvas2dEnv;
  none: Record<string, never>;
}

/** One bench. `S`: the state that `setup` makes and `run` uses. */
export interface Bench<N extends BenchNeed, S> {
  /** Stable id `swf.<module>`. */
  id: string;
  needs: N;
  /** Makes the inputs once. Loads swfkit modules with import(), so that a test can import the bench file. */
  setup(env: BenchEnvs[N]): Promise<S>;
  /** The work of one iteration. */
  run(state: S): void;
  /** Frees what `setup` made. */
  dispose(state: S): void;
}
