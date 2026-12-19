// The three.js parts of the GPU renderer (gpu.ts, gpufilter.ts, gputex.ts): pooled draws, their geometry and stencil
// state, the targets, byte textures and the fullscreen pass. No other module of swfkit draws with them.
import * as THREE from 'three';
import type { Matrix } from './format/doc';

/** A queued draw: a mesh with its own material (programs are shared), so each draw keeps its uniforms. */
export interface Draw { mesh: THREE.Mesh; mat: THREE.RawShaderMaterial; u: Record<string, THREE.IUniform> }

/** A geometry of 2D positions. */
function positions(a: Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a, 2));
  // three sorts draws by depth with the bounding sphere, which it cannot compute from 2D positions; draws keep their
  // queue order (renderOrder) and nothing culls them
  g.boundingSphere = new THREE.Sphere();
  return g;
}

/** The unit square (two triangles), the geometry of every cover. */
export const QUAD = positions(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]));

/** The corners of a rectangle as two triangles (0 or 1 on each axis, VERT_RECT): top left, top right, bottom left,
 *  then top right, bottom right, bottom left. */
const CORNERS = new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]);

/** A geometry of the rectangles `rects` (x0, y0, x1, y1 each, one instance each) for VERT_RECT, with `colours` (4 bytes
 *  each) for VERT_RUN. Each geometry has its own corner buffer: a disposed geometry deletes the buffers of its
 *  attributes. */
export function rectGeometry(rects: Float32Array, colours?: Uint8Array): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(CORNERS, 2));
  g.setAttribute('rect', new THREE.InstancedBufferAttribute(rects, 4));
  if (colours) g.setAttribute('color', new THREE.InstancedBufferAttribute(colours, 4, true));
  g.instanceCount = rects.length / 4;
  g.boundingSphere = new THREE.Sphere();
  return g;
}

/** Sets the world matrix of `mesh` to the 2D matrix `m`. */
export function setMatrix(mesh: THREE.Mesh, m: Matrix) {
  mesh.matrixWorld.set(m.a, m.c, 0, m.tx, m.b, m.d, 0, m.ty, 0, 0, 1, 0, 0, 0, 0, 1);
}

/** Sets the stencil test and write of material `m` (`fail` also on a depth fail). */
export function stencil(m: THREE.Material, func: THREE.StencilFunc, ref: number, funcMask: number, writeMask: number, fail: THREE.StencilOp, pass: THREE.StencilOp) {
  m.stencilWrite = true;
  m.stencilFunc = func;
  m.stencilRef = ref;
  m.stencilFuncMask = funcMask;
  m.stencilWriteMask = writeMask;
  m.stencilFail = fail;
  m.stencilZFail = fail;
  m.stencilZPass = pass;
}

/** Blends source times 1 plus the target times `dst`, in colour and alpha. */
export function blendFactors(m: THREE.Material, dst: THREE.BlendingDstFactor) {
  m.blendSrc = m.blendSrcAlpha = THREE.OneFactor;
  m.blendDst = m.blendDstAlpha = dst;
}

/** A draw of the unit square with shader `vert` and `frag`: premultiplied blend, no depth, both sides. `colour`
 *  false: the draw writes the stencil only. */
export function makeDraw(vert: string, frag: string, uniforms: Record<string, THREE.IUniform>, colour: boolean): Draw {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader: frag, uniforms,
    depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, colorWrite: colour,
    // fan triangles wind both ways (the stencil counts both), and the y-down camera flips the rest
    side: THREE.DoubleSide,
  });
  blendFactors(mat, THREE.OneMinusSrcAlphaFactor);
  const mesh = new THREE.Mesh(QUAD, mat);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  return { mesh, mat, u: mat.uniforms };
}

/** Draws of one kind, reused from flush to flush. `owns`: each draw owns its geometry (`upload`). */
export class Pool {
  private items: Draw[] = [];
  private n = 0;
  constructor(private make: () => Draw, readonly owns = false) {}
  next(): Draw {
    let d = this.items[this.n];
    if (!d) { d = this.make(); this.items.push(d); }
    this.n++;
    return d;
  }
  reset() { this.n = 0; }
  dispose() { for (const d of this.items) { d.mat.dispose(); if (this.owns) d.mesh.geometry.dispose(); } }
}

/** Writes `n` rectangles `rects` (x0, y0, x1, y1) into the geometry of draw `d` of a pool that owns its geometry. A
 *  geometry too small for them is made again for `cap` rectangles, doubled until they fit, so a pool draw grows
 *  rarely. */
export function upload(d: Draw, n: number, cap: number, rects: Float32Array) {
  const old = d.mesh.geometry, p = old.getAttribute('rect');
  let g: THREE.InstancedBufferGeometry;
  if (old instanceof THREE.InstancedBufferGeometry && p && p.count >= n) g = old;
  else {
    old.dispose();
    while (cap < n) cap *= 2;
    g = rectGeometry(new Float32Array(cap * 4));
    d.mesh.geometry = g;
  }
  const a = g.getAttribute('rect') as THREE.BufferAttribute;
  a.array.set(rects);
  send(a, rects.length);
  g.instanceCount = n;
}

/** Sends the first `n` numbers of attribute `a` to the GPU at its next draw. */
function send(a: THREE.BufferAttribute, n: number) {
  a.setUsage(THREE.DynamicDrawUsage);
  a.clearUpdateRanges();
  a.addUpdateRange(0, n);
  a.needsUpdate = true;
}

/** Sends the first `n` rectangles and colours of geometry `g` (`rectGeometry` with colours), written in place into
 *  its arrays, to the GPU at its next draw. */
export function sendRects(g: THREE.InstancedBufferGeometry, n: number) {
  send(g.getAttribute('rect') as THREE.BufferAttribute, n * 4);
  send(g.getAttribute('color') as THREE.BufferAttribute, n * 4);
  g.instanceCount = n;
}

/** `t` sampled at the nearest texel, as it is stored: no flip, no mipmaps. */
export function nearest<T extends THREE.Texture>(t: T): T {
  t.flipY = false;
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  return t;
}

/** A texture of the bytes `data`: w x h texels of `format`, sampled at the nearest texel. */
export function byteTexture(data: Uint8Array, w: number, h: number, format: THREE.PixelFormat = THREE.RGBAFormat): THREE.DataTexture {
  const t = nearest(new THREE.DataTexture(data, w, h, format, THREE.UnsignedByteType));
  t.needsUpdate = true;
  return t;
}

/** A target of 8-bit RGBA: with stencil (composition and groups), or plain (filter passes). */
export function target(w: number, h: number, withStencil: boolean): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, withStencil
    ? { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }
    : { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
}

/** The composition targets by size, for each WebGL renderer: 16 times the frame, and only in use between `begin`
 *  and `end` of one renderer, so all SwfGpuRenderers of a size share one. */
const COMPS = new WeakMap<THREE.WebGLRenderer, Map<string, { target: THREE.WebGLRenderTarget; users: number }>>();

/** The shared composition target of size `w` x `h` (with stencil). Give it back with `dropComp`. */
export function takeComp(gl: THREE.WebGLRenderer, w: number, h: number): THREE.WebGLRenderTarget {
  let m = COMPS.get(gl);
  if (!m) COMPS.set(gl, (m = new Map()));
  let e = m.get(`${w}x${h}`);
  if (!e) m.set(`${w}x${h}`, (e = { target: target(w, h, true), users: 0 }));
  e.users++;
  return e.target;
}

/** Gives back a composition target of `takeComp`; the last user disposes it. */
export function dropComp(gl: THREE.WebGLRenderer, t: THREE.WebGLRenderTarget) {
  const m = COMPS.get(gl), key = `${t.width}x${t.height}`, e = m?.get(key);
  if (!m || !e || --e.users > 0) return;
  e.target.dispose();
  m.delete(key);
}

const VERT = /* glsl */ `precision highp float;
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

let geom: THREE.BufferGeometry | null = null;
/** One triangle that covers the clip space. */
function fullscreen(): THREE.BufferGeometry {
  if (!geom) {
    geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  }
  return geom;
}

let warmRT: THREE.WebGLRenderTarget | null = null;
/** A target of 1 px for a draw that only makes programs ready at load. */
export function warmTarget(): THREE.WebGLRenderTarget {
  return (warmRT ??= new THREE.WebGLRenderTarget(1, 1));
}

/** A fullscreen fragment-shader pass. `frag` is the body of a GLSL ES 3.0 shader: its uniforms and a `void main()`
 *  that writes `fragColor`. */
export class FSPass {
  mat: THREE.RawShaderMaterial;
  mesh: THREE.Mesh;
  scene = new THREE.Scene();
  cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  constructor(frag: string, uniforms: Record<string, THREE.IUniform> = {}) {
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: `precision highp float;\nprecision highp int;\nout vec4 fragColor;\n${frag}`,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      transparent: false,
    });
    this.mesh = new THREE.Mesh(fullscreen(), this.mat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }
  get u() { return this.mat.uniforms; }
  /** Draws the pass once into 1 px (at load), so that its program is ready. The render target stays as it was. */
  warm(renderer: THREE.WebGLRenderer) {
    const keep = renderer.getRenderTarget();
    this.render(renderer, warmTarget());
    renderer.setRenderTarget(keep);
  }
  render(renderer: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null) {
    renderer.setRenderTarget(to);
    renderer.render(this.scene, this.cam);
  }
  dispose() {
    this.mat.dispose();
  }
}
