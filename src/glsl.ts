// The shader texts of the GPU renderer (gpu.ts, gpufilter.ts) and the codes of their uniforms. Each text is the source
// of one three.js RawShaderMaterial (GLSL ES 3.0), the body of one FSPass (gl.ts), or a part that such texts share.
import { FLASH_GRID as SS } from './geom';
import { RADIAL_FLOOR } from './gradient';

/** Blend modes that make a group (both renderers: FRAG_COMP here, `composite` of soft.ts). 0 (layer) is the group alone: its
 *  colour transform applies to the whole object, not to each child. 8 (add) blends with fixed factors. The others
 *  read the target below. */
const BLEND_MODE: Record<string, number> = { layer: 0, multiply: 1, screen: 2, lighten: 3, darken: 4, difference: 5, overlay: 6, hardlight: 7, add: 8, subtract: 9, invert: 10 };
const ADD = 8;

/** A box: the unit square through the matrix, with each side pushed `margin` samples out along the sides next to it
 *  (a cover reaches every sample that a fill or a line marked: their points move to whole samples and line edges
 *  snap). */
const VERT_BOX = /* glsl */ `precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float margin;
in vec2 position;
void main() {
  vec4 d = modelViewMatrix * vec4(position, 0.0, 1.0);
  vec2 ex = (modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xy, ey = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy;
  vec2 s = position * 2.0 - 1.0;
  float lx = length(ex), ly = length(ey);
  if (lx > 1e-6) d.xy += margin * s.x * ex / lx;
  if (ly > 1e-6) d.xy += margin * s.y * ey / ly;
  gl_Position = projectionMatrix * d;
}`;

/** The corner of rectangle `rect` (x0, y0, x1, y1) that `position` (0 or 1 on each axis) names: the exact x0, x1, y0
 *  or y1, no sum. */
const CORNER = /* glsl */ `
in vec2 position;
in vec4 rect;
vec4 corner() { return vec4(position.x > 0.5 ? rect.z : rect.x, position.y > 0.5 ? rect.w : rect.y, 0.0, 1.0); }`;

/** Rectangles of samples (scan.ts), one instance each: the covered samples of a fill or of the outline of a line. */
const VERT_RECT = /* glsl */ `precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;${CORNER}
void main() { gl_Position = projectionMatrix * modelViewMatrix * corner(); }`;

const FRAG_NONE = /* glsl */ `precision highp float;
out vec4 fragColor;
void main() { fragColor = vec4(0.0); }`;

/** A run: rectangles of samples (one instance each) with a straight colour each. */
const VERT_RUN = /* glsl */ `precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;${CORNER}
in vec4 color;
out vec4 vColor;
void main() { vColor = color; gl_Position = projectionMatrix * modelViewMatrix * corner(); }`;

const FRAG_RUN = /* glsl */ `precision highp float;
in vec4 vColor;
out vec4 fragColor;
void main() { fragColor = vec4(vColor.rgb * vColor.a, vColor.a); }`;

/** A cover in one colour, written as it is (the caller premultiplies it). */
const FRAG_FLAT = /* glsl */ `precision highp float;
uniform vec4 color;
out vec4 fragColor;
void main() { fragColor = color; }`;

/** `s` over `d` in premultiplied bytes, as Flash Player blends: the target keeps d * (256 - alpha) >> 8. */
const OVER8 = /* glsl */ `
ivec4 over8(ivec4 s, ivec4 d) { return s + ((d * (256 - s.a)) >> 8); }`;

/** The smooth mix of Flash Player (smoothMix of bitmap.ts): premultiplied bytes, weights `t` of 8 bits, two px at a
 *  time. `a` and `b` are the top px, `d` and `e` the px below them. `across`: mix across first, else down first. */
const MIX8 = /* glsl */ `
ivec4 lerp8(ivec4 a, ivec4 b, int t) { return a + (((b - a) * t) >> 8); }
ivec4 mix8(ivec4 a, ivec4 b, ivec4 d, ivec4 e, ivec2 t, bool across) {
  return across ? lerp8(lerp8(a, b, t.x), lerp8(d, e, t.x), t.y) : lerp8(lerp8(a, d, t.y), lerp8(b, e, t.y), t.x);
}`;

/** The mean of the SS x SS samples of a px (`p`: its first sample) in bytes, rounded down, as Flash Player stores a
 *  px. The small number keeps a whole byte from a float error below it. */
const MEAN_PX = /* glsl */ `
ivec4 meanPx(sampler2D t, ivec2 p) {
  vec4 s = vec4(0.0);
  for (int j = 0; j < ${SS}; j++) for (int i = 0; i < ${SS}; i++) s += texelFetch(t, p + ivec2(i, j), 0);
  return ivec4(floor(s * (255.0 / ${SS * SS}.0) + 0.001));
}`;

/** A colour transform on the premultiplied colour `q`, as the span code of Flash Player does it. `faded`: a transform
 *  that only multiplies alpha, by `fade` / 256 (measured). `cxFloat`: the float path, with the
 *  rcpps values of rcpps.ts. Each result is truncated. */
const CX = /* glsl */ `
uniform int fade;
uniform vec4 cxM;
uniform vec4 cxA;
uniform vec4 rcpps[64];
vec4 faded(vec4 q) { return vec4((ivec4(q * 255.0 + 0.5) * fade) >> 8) / 255.0; }
vec4 cxFloat(vec4 q) {
  int A = int(q.a * 255.0 + 0.5);
  vec4 m = floor(cxM * 256.0 + 0.5), add = floor(cxA * 255.0 + 0.5);
  float na = clamp(float(A) * (m.a / 256.0) + add.a, 0.0, 255.0);
  if (A == 0 || na <= 0.0) return vec4(0.0);
  vec3 v = clamp(floor(q.rgb * 255.0 + 0.5) * rcpps[A >> 2][A & 3] * (m.rgb / 256.0) + add.rgb, 0.0, 255.0);
  return vec4(floor(v * (na * (1.0 / 255.0))), floor(na)) / 255.0;
}`;

/** A solid colour with alpha (premultiplied bytes) over the copy `dst` of the target, in bytes (OVER8). `shift`:
 *  from target texels to `dst` texels. */
const FRAG_FLATB = /* glsl */ `precision highp float;
precision highp int;
uniform vec4 color;
uniform sampler2D dst;
uniform int shift;
out vec4 fragColor;
${OVER8}
void main() {
  ivec4 s = ivec4(color * 255.0 + 0.5), d = ivec4(texelFetch(dst, ivec2(gl_FragCoord.xy) + shift, 0) * 255.0 + 0.5);
  fragColor = vec4(over8(s, d)) / 255.0;
}`;

/** The paint of a cover. `kind`: 0 solid (the colour transform applied), 1 linear, 2 radial (no focal point, spread
 *  pad), 3 focal gradient (`tex`: a ramp of 257 premultiplied colours, the colour transform applied), 4 bitmap
 *  (straight-alpha texels, premultiplied with `pm`), 5 a texel as it is (text: `tex` the premultiplied colour, `tex2`
 *  the density of each channel). `inv` maps device px (rows top down) to the paint space. `origin`: the target texel
 *  (x, GL y) of the top left corner of the frame. `bytes`: blend over the copy `dst` of the target in bytes (OVER8,
 *  text as saffron.ts `textByte`). `shift`: from target texels to `dst` texels. `pxPass`: the draw goes into a px
 *  target of the group size, one texel for each device px, and writes the colour of the paint without the blend (in
 *  bytes when `bytes`); FRAG_PXPAINT then blends it. docs/RENDERING.md has the rules of bitmap fills, gradients and
 *  colour transforms. */
const FRAG_PAINT = /* glsl */ `precision highp float;
precision highp int;
uniform int kind;
uniform vec4 color;
uniform mat3 inv;
uniform sampler2D tex;
uniform sampler2D tex2;
uniform int spread; // the index in SPREADS (format/shape.ts): 0 pad, 1 reflect, 2 repeat
uniform float focal;
uniform vec2 texSize;
uniform bool repeat;
uniform bool edge;
uniform bool pm;
uniform bool smoothing;
uniform int mixing;
uniform vec2 origin;
uniform bool bytes;
uniform sampler2D dst;
uniform int shift;
uniform int cxf;
uniform ivec4 steps;
uniform ivec2 start;
uniform int rim;
uniform sampler2D runs;
uniform bool useRuns;
uniform bool pxPass;
out vec4 fragColor;
${CX}
${OVER8}
${MIX8}
// kind 5: the density of the px (tex2)
vec4 cover2 = vec4(0.0);
vec4 texel(ivec2 p) {
  ivec2 s = ivec2(texSize);
  if (repeat) p = ivec2(mod(vec2(p), texSize));
  else if (edge) p = clamp(p, ivec2(0), s - 1);
  else if (p.x < 0 || p.y < 0 || p.x >= s.x || p.y >= s.y) return vec4(0.0);
  vec4 c = texelFetch(tex, p, 0);
  return pm ? c : vec4(c.rgb * c.a, c.a);
}
ivec4 bytes4(ivec2 p) { return ivec4(texel(p) * 255.0 + 0.5); }
// a px of a smooth fill that does not repeat whose texel is on the edge of the bitmap or outside it (bitmapRim of bitmap.ts). rim 1: the 4 weights of the clamped texels. rim 2 and 3: the box mean of
// the texels from uv to uv plus the largest step, the first and last ones weighed by their part (rim 2 leaves out
// the texels of alpha 0).
vec4 rimTexel(ivec2 uv) {
  ivec2 s = ivec2(texSize);
  if (rim == 1) {
    ivec2 f = (uv >> 8) & 255, i = clamp(uv >> 16, ivec2(0), s - 1), j = clamp((uv >> 16) + 1, ivec2(0), s - 1);
    int w00 = ((256 - f.x) * (256 - f.y)) >> 8, w01 = ((256 - f.x) * f.y) >> 8, w10 = (f.x * (256 - f.y)) >> 8;
    ivec4 r = bytes4(i) * w00 + bytes4(ivec2(j.x, i.y)) * w10 + bytes4(ivec2(i.x, j.y)) * w01 + bytes4(j) * (256 - w00 - w01 - w10);
    return vec4(r >> 8) / 255.0;
  }
  ivec2 e = ivec2(max(abs(steps.x), abs(steps.z)), max(abs(steps.y), abs(steps.w)));
  ivec2 lo = uv >> 16, hi = (uv + e) >> 16, f0 = 255 - ((uv >> 8) & 255), f1 = ((uv + e) >> 8) & 255;
  ivec4 sum = ivec4(0);
  int total = 0;
  for (int y = max(lo.y, 0); y <= min(hi.y, s.y - 1); y++) for (int x = max(lo.x, 0); x <= min(hi.x, s.x - 1); x++) {
    ivec4 c = bytes4(ivec2(x, y));
    if (c.a == 0 && rim == 2) continue;
    int wx = x == lo.x ? f0.x : x == hi.x ? f1.x : 256;
    int w = y == lo.y ? (wx * f0.y) >> 8 : y == hi.y ? (wx * f1.y) >> 8 : wx;
    sum += c * w;
    total += w;
  }
  if (sum.a != 0) {
    if (total < 65536) return vec4(((uvec4(sum) * (16777216u / uint(total))) >> 24) & 255u) / 255.0;
    return vec4(sum / total) / 255.0;
  }
  if (total != 0 && rim == 3) return vec4(0.0);
  return texel(clamp(lo, ivec2(0), s - 1));
}
// the device px (rows top down) of the px centre fc (target samples, GL rows)
ivec2 devPx(vec2 fc) { return ivec2(floor(vec2(fc.x - origin.x, origin.y - fc.y) / ${SS}.0)); }
// the premultiplied texel of a bitmap for the px centre fc (p: its place in the bitmap). mixing 0: a picture of the
// renderer, sampled at the px centre in floats. mixing 1 (across first) or 2 (down first): a bitmap fill, with the
// 16.16 numbers of the plugin (bitmapPlace of bitmap.ts), sampled at the px corner.
vec4 bitmapTexel(vec2 fc, vec2 p) {
  if (mixing != 0) {
    ivec2 dp = devPx(fc);
    ivec2 uv = dp.x * steps.xy + dp.y * steps.zw + start, i = uv >> 16, s = ivec2(texSize);
    if (rim != 0 && !(i.x > 0 && i.y > 0 && i.x < s.x - 1 && i.y < s.y - 1)) return rimTexel(uv);
    if (!smoothing) return texel(i);
    ivec4 r = mix8(bytes4(i), bytes4(i + ivec2(1, 0)), bytes4(i + ivec2(0, 1)), bytes4(i + ivec2(1, 1)), (uv >> 8) & 255, mixing == 1);
    return vec4(r) / 255.0;
  }
  if (smoothing) {
    vec2 f = p - 0.5;
    ivec2 i = ivec2(floor(f));
    vec2 t = f - floor(f);
    return mix(mix(texel(i), texel(i + ivec2(1, 0)), t.x), mix(texel(i + ivec2(0, 1)), texel(i + ivec2(1, 1)), t.x), t.y);
  }
  return texel(ivec2(floor(p)));
}
// the colour of a bitmap px under the colour transform. fade: alpha only (CX). cxf 1, a bitmap with alpha: the span
// code of Flash Player, the table path where the runs of the frame (spans.ts) are 0, else the float path. cxf 2, an
// opaque bitmap under a transform that keeps alpha 255: byte * m >> 8 plus the add, clamped, as a solid colour
// (measured).
vec4 bitmapColor(vec2 fc, vec2 p) {
  vec4 q = bitmapTexel(fc, p);
  if (fade > 0) return faded(q);
  if (cxf != 0) {
    int A = int(q.a * 255.0 + 0.5);
    vec4 m = floor(cxM * 256.0 + 0.5), add = floor(cxA * 255.0 + 0.5);
    if (cxf == 2) return vec4(clamp(((ivec3(q.rgb * 255.0 + 0.5) * ivec3(m.rgb)) >> 8) + ivec3(add.rgb), 0, 255), 255) / 255.0;
    if (useRuns && texelFetch(runs, devPx(fc), 0).r < 0.5) {
      // the table path: byte tables (i * m >> 8) + add, clamped. The colour is unpremultiplied
      // with 0xff00 / a first and multiplied by (alpha + 1) >> 8 last.
      ivec4 mi = ivec4(m), ai = ivec4(add);
      int at = A == 0 ? 0 : clamp(((A * mi.a) >> 8) + ai.a, 0, 255);
      if (at == 0) return vec4(0.0);
      ivec3 pc = ivec3(q.rgb * 255.0 + 0.5);
      if (A < 255) pc = ((pc * (65280 / A)) >> 8) & 255;
      return vec4((clamp(((pc * mi.rgb) >> 8) + ai.rgb, 0, 255) * (at + 1)) >> 8, at) / 255.0;
    }
    return cxFloat(q);
  }
  vec4 c = q.a > 0.0 ? vec4(q.rgb / q.a, q.a) : vec4(0.0);
  c = clamp(c * cxM + cxA, 0.0, 1.0);
  return vec4(c.rgb * c.a, c.a);
}
// the ramp colour of a gradient at the top left corner of the px. A linear index is rounded down: the small number
// keeps a corner that is exactly on an index (a gradient of a whole number of px) from a float error below it.
vec4 gradientColor(vec2 fc) {
  vec2 p = (inv * vec3(fc.x - origin.x - ${SS / 2}.0, origin.y - fc.y - ${SS / 2}.0, 1.0)).xy;
  float v;
  if (kind == 1) v = floor((p.x + 1.0) * 128.0 + 0.001);
  else if (kind == 2) v = floor(min(256.0, 256.0 * sqrt(max(dot(p, p), ${RADIAL_FLOOR}))) + 0.5);
  else {
    float k = 1.0 / (1.0 - focal * focal), xf = p.x - focal, b = xf * focal * k;
    v = floor((b + sqrt((xf * xf + p.y * p.y) * k + b * b)) * 256.0 + 0.5);
  }
  int i = int(v);
  i = spread == 0 ? clamp(i, 0, 256) : (spread == 1 && (i & 256) != 0 ? ~i : i) & 255;
  return texelFetch(tex, ivec2(i, 0), 0);
}
vec4 paintColor() {
  if (kind == 0) return vec4(color.rgb * color.a, color.a);
  // a bitmap or a gradient takes one colour for each device px (the samples of a px only give its coverage). fc: the
  // px centre in target samples
  vec2 fc = pxPass ? (floor(gl_FragCoord.xy) + 0.5) * ${SS}.0 - float(shift) : (floor(gl_FragCoord.xy / ${SS}.0) + 0.5) * ${SS}.0;
  if (kind != 4 && kind != 5) return gradientColor(fc);
  vec2 p = (inv * vec3(fc.x - origin.x, origin.y - fc.y, 1.0)).xy;
  if (kind == 4) return bitmapColor(fc, p);
  ivec2 q = ivec2(floor(p)), s = ivec2(texSize);
  if (q.x < 0 || q.y < 0 || q.x >= s.x || q.y >= s.y) return vec4(0.0);
  cover2 = texelFetch(tex2, q, 0);
  return texelFetch(tex, q, 0);
}
void main() {
  vec4 c = paintColor();
  if (pxPass) { fragColor = bytes ? vec4(ivec4(c * 255.0 + 0.5)) / 255.0 : c; return; }
  if (bytes) {
    ivec4 s = ivec4(c * 255.0 + 0.5), d = ivec4(texelFetch(dst, ivec2(gl_FragCoord.xy) + shift, 0) * 255.0 + 0.5);
    if (kind == 5) c = vec4(d + (((s - ((d * s.a) >> 8)) * ivec4(cover2 * 255.0 + 0.5)) >> 8)) / 255.0;
    else c = vec4(over8(s, d)) / 255.0;
  }
  fragColor = c;
}`;

/** The paint of a cover from its px target (FRAG_PAINT `pxPass`): the texel of the device px of each sample, blended
 *  in bytes over the copy `dst` of the target when `bytes` (OVER8). `shift`: from target texels to the texels of `dst`
 *  and to the samples of `px`. */
const FRAG_PXPAINT = /* glsl */ `precision highp float;
precision highp int;
uniform sampler2D px;
uniform sampler2D dst;
uniform int shift;
uniform bool bytes;
out vec4 fragColor;
${OVER8}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy) + shift;
  vec4 c = texelFetch(px, t / ${SS}, 0);
  if (bytes) c = vec4(over8(ivec4(c * 255.0 + 0.5), ivec4(texelFetch(dst, t, 0) * 255.0 + 0.5))) / 255.0;
  fragColor = c;
}`;

/** A group onto the target below: its colour transform (CX: `fade`, else the float path when `cx`), then a blend mode
 *  (0 normal in bytes, OVER8. 8 add by the blend factors. The others read the target below). Over an opaque target
 *  the modes work on the premultiplied bytes as Flash Player does (`flashBlend`, measured). Over a target with alpha
 *  they are the separable modes of Canvas2D. `shift`: the texel of the group for a texel of the target below is
 *  `shift` further right and up (the margin of the group target less the margin of the target below), divided by
 *  `srcDiv` (SS when the group is a px target of the filters, else 1). */
const FRAG_COMP = /* glsl */ `precision highp float;
precision highp int;
uniform sampler2D src;
uniform int srcDiv;
uniform sampler2D dst;
uniform int mode;
uniform bool cx;
uniform int shift;
out vec4 fragColor;
${CX}
${OVER8}
vec3 hard(vec3 b, vec3 s) { vec3 s2 = 2.0 * s; return mix(b * s2, b + (s2 - 1.0) - b * (s2 - 1.0), step(0.5, s)); }
vec3 blendOf(vec3 b, vec3 s) {
  if (mode == 1) return b * s;
  if (mode == 2) return b + s - b * s;
  if (mode == 3) return max(b, s);
  if (mode == 4) return min(b, s);
  if (mode == 5) return abs(b - s);
  if (mode == 6) return hard(s, b);
  if (mode == 9) return max(b - s, 0.0);
  if (mode == 10) return 1.0 - b;
  return hard(b, s);
}
// A blend mode over an opaque target in bytes: d the byte below, p and a the premultiplied source. Each mode is
// (255 - a) * d + a * B(d, p / a) over 255, rounded down: the W3C mix of the mode with alpha, exact in integers.
// The high branch of overlay and hardlight is 1 lower when the result is whole. Subtract is d - p, clamped.
int flashBlend(int d, int p, int a) {
  if (mode == 9) return max(d - p, 0);
  int n = (255 - a) * d;
  if (mode == 1) n += d * p;
  else if (mode == 2) n += a * d + 255 * p - d * p;
  else if (mode == 3) n += max(a * d, 255 * p);
  else if (mode == 4) n += min(a * d, 255 * p);
  else if (mode == 5) n += abs(a * d - 255 * p);
  else if (mode == 10) n += a * (255 - d);
  else n += (mode == 6 ? 2 * d <= 255 : 2 * p <= a) ? 2 * d * p : 255 * a - 2 * (255 - d) * (a - p) - 1;
  return clamp(n / 255, 0, 255);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) + shift;
  vec4 s = texelFetch(src, p / srcDiv, 0);
  if (fade > 0) s = faded(s);
  else if (cx) s = cxFloat(s);
  // no colour: add and the normal blend leave the target as it is, so the sample is not written
  if (mode == ${ADD}) { if (s == vec4(0.0)) discard; fragColor = s; return; }
  ivec4 si = ivec4(s * 255.0 + 0.5);
  if (mode == 0 && si == ivec4(0)) discard;
  // OVER8 of an opaque byte keeps it: (d * 1) >> 8 is 0
  if (mode == 0 && si.a == 255) { fragColor = vec4(si) / 255.0; return; }
  vec4 d = texelFetch(dst, p, 0);
  ivec4 di = ivec4(d * 255.0 + 0.5);
  if (mode == 0) { fragColor = vec4(over8(si, di)) / 255.0; return; }
  if (di.a == 255) {
    fragColor = vec4(flashBlend(di.r, si.r, si.a), flashBlend(di.g, si.g, si.a), flashBlend(di.b, si.b, si.a), 255) / 255.0;
    return;
  }
  vec3 cs = s.a > 0.0 ? s.rgb / s.a : vec3(0.0), cb = d.a > 0.0 ? d.rgb / d.a : vec3(0.0);
  fragColor = vec4(s.rgb * (1.0 - d.a) + d.rgb * (1.0 - s.a) + s.a * d.a * blendOf(cb, cs), s.a + d.a - s.a * d.a);
}`;

/** A homography from the unit square to device px (`hom`, row-major in a mat3 as three stores it). `size`: the
 *  target; `shift`: its margin (the frame starts `shift` texels inside it). */
const VERT_WARP = /* glsl */ `precision highp float;
uniform mat3 hom;
uniform vec2 size;
uniform float shift;
in vec2 position;
void main() {
  vec3 p = hom * vec3(position, 1.0);
  gl_Position = vec4(2.0 * (p.x + shift * p.z) / size.x - p.z, p.z - 2.0 * (p.y + shift * p.z) / size.y, 0.0, p.z);
}`;

/** The flat picture of a perspective group, as Flash Player maps the bitmap of a 3D object (the
 *  order of the mix measured, docs/RENDERING.md), into a px target (FSPass body). `src` is the bitmap of the picture
 *  (a px target, each px the mean of its samples in bytes). A device px takes the place of its top left corner and
 *  mixes 4 picture px down first (MIX8). The corners of the picture are the centres of its corner px, so a picture of
 *  W px takes the place of W - 1 px. `inv` maps frame samples (rows top down) to picture px (0..`count`), projective.
 *  `origin`: the texel of the group target (x, GL y) of the top left corner of the frame. `tile`: the px of `src` (x,
 *  row from the top) that holds picture px (0, 0), and the rows of px in `src`. FRAG_SAMPLES then draws the px under
 *  the warped tile. */
const WARP_FRAG = /* glsl */ `
uniform sampler2D src;
uniform mat3 inv;
uniform vec2 origin;
uniform vec2 count;
uniform vec3 tile;
${MIX8}
ivec4 px(ivec2 b) { return ivec4(texelFetch(src, ivec2(b.x + int(tile.x), int(tile.z) - 1 - (b.y + int(tile.y))), 0) * 255.0 + 0.5); }
void main() {
  // a sample of the px in the group target: every sample of a px takes the same place
  vec2 f = gl_FragCoord.xy * ${SS}.0;
  vec2 c = floor(vec2(f.x - origin.x, origin.y - f.y) / ${SS}.0) * ${SS}.0;
  vec3 q = inv * vec3(c, 1.0);
  vec2 t = clamp(q.xy / q.z * (count - 1.0) / count, vec2(0.0), count - 1.0);
  ivec2 uv = ivec2(floor(t * 65536.0)), i = uv >> 16;
  fragColor = vec4(mix8(px(i), px(i + ivec2(1, 0)), px(i + ivec2(0, 1)), px(i + ivec2(1, 1)), (uv >> 8) & 255, false)) / 255.0;
}`;

/** Filter passes (FSPass bodies) read texels inside `area` (GL texels: x0, y0, x1, y1) only: outside it a target
 *  holds older frames. */
const AREA = /* glsl */ `
uniform vec4 area;
bool inArea(vec2 p) { return p.x >= area.x && p.y >= area.y && p.x < area.z && p.y < area.w; }`;

/** Flash Player filters the bitmap of an object: whole px, 8 bits a channel (filter.ts has the rules and the same
 *  arithmetic in JS). A filter pass works on such a bitmap in a px target: one texel a px, `area` in px.
 *  `px(t, p)` reads px `p` (GL orientation) as whole numbers 0..255, 0 outside the area. */
const BITMAP = /* glsl */ `${AREA}
bool inside(ivec2 p) { return inArea(vec2(p) + 0.5); }
ivec4 px(sampler2D t, ivec2 p) { return inside(p) ? ivec4(texelFetch(t, p, 0) * 255.0 + 0.5) : ivec4(0); }`;

/** The bitmap of a group into a px target: each px is the mean of its samples, rounded down to 8 bits (MEAN_PX). */
const BITMAP_FRAG = /* glsl */ `
uniform sampler2D src;
${MEAN_PX}
void main() { fragColor = vec4(meanPx(src, ivec2(gl_FragCoord.xy) * ${SS})) / 255.0; }`;

/** A px target into a sample target: each sample takes the value of its px. */
const SAMPLES_FRAG = /* glsl */ `
uniform sampler2D src;
void main() { fragColor = texelFetch(src, ivec2(gl_FragCoord.xy) / ${SS}, 0); }`;

/** SAMPLES_FRAG as the fragment shader of a draw (the warped tiles of a perspective group). */
const FRAG_SAMPLES = /* glsl */ `precision highp float;
out vec4 fragColor;
${SAMPLES_FRAG}`;

/** The sums of BLOCK px along `dir` from each px (px outside the area are 0), as whole numbers: BOX_FRAG reads a
 *  block of BLOCK px in one fetch. A sum is at most 255 * 8 = 2040, so a half float target holds it exactly. */
const BLOCK = 8;
const BLOCK_FRAG = /* glsl */ `${BITMAP}
uniform sampler2D src;
uniform ivec2 dir;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec4 s = ivec4(0);
  for (int k = 0; k < ${BLOCK}; k++) s += px(src, p + dir * k);
  fragColor = vec4(s);
}`;

/** One pass of a box blur of `width` px along `dir` (boxPass of filter.ts). `invert`: the pass reads 255 - the
 *  value inside the area (the alpha of an inner glow). `useBlocks`: `blocks` holds the sums of BLOCK_FRAG for `src`. */
const BOX_FRAG = /* glsl */ `${BITMAP}
uniform sampler2D src;
uniform sampler2D blocks;
uniform bool useBlocks;
uniform ivec2 dir;
uniform float width;
uniform bool invert;
vec4 val(ivec2 p) {
  if (!inside(p)) return vec4(0.0);
  vec4 v = vec4(px(src, p));
  return invert ? 255.0 - v : v;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float r = (width - 1.0) * 0.5;
  int n = min(int(floor(r)), 255);
  float part = r - float(n);
  // the taps inside the area only (the others read 0): no test in the loop, the sum of whole numbers is exact
  int at = p.x * dir.x + p.y * dir.y;
  int lo = max(-n, int(area.x) * dir.x + int(area.y) * dir.y - at);
  int hi = min(n, int(area.z) * dir.x + int(area.w) * dir.y - 1 - at);
  vec4 acc = vec4(0.0);
  int k = lo;
  if (useBlocks) for (; k + ${BLOCK - 1} <= hi; k += ${BLOCK}) acc += texelFetch(blocks, p + dir * k, 0);
  for (; k <= hi; k++) acc += floor(texelFetch(src, p + dir * k, 0) * 255.0 + 0.5);
  if (invert) acc = float(max(hi - lo + 1, 0)) * 255.0 - acc;
  if (part > 0.0) acc += part * (val(p - dir * (n + 1)) + val(p + dir * (n + 1)));
  fragColor = floor(acc / width + 0.0001) / 255.0;
}`;

/** Glow and drop shadow from the blurred alpha of the object, as the plugin's kernel: the alpha moved by the taps
 *  (shadowTaps of filter.ts), times `strength` (8.8 fixed), in the shadow colour (straight, 0..255), then with
 *  the object by `mode`: 0 the object over the shadow, 1 knockout, 2 the shadow alone, 3 inner (the shadow atop the
 *  object; `blurred` is then the blur of the inverted alpha), 4 inner alone. */
const SHADOW_FRAG = /* glsl */ `${BITMAP}
uniform sampler2D src;
uniform sampler2D blurred;
uniform ivec2 offset;
uniform ivec4 taps;
uniform int strength;
uniform ivec4 color;
uniform int mode;
${OVER8}
ivec4 mul255(ivec4 c, int a) {
  ivec4 p = c * a;
  return (p + 128 + ((p + 127) >> 8)) >> 8;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec4 s = px(src, p);
  // y points down in Flash Player and up here: the px above is + 1
  ivec2 q = p + ivec2(-offset.x, offset.y);
  int a = (px(blurred, q).a * taps.x + px(blurred, q + ivec2(-1, 0)).a * taps.y + px(blurred, q + ivec2(0, 1)).a * taps.z + px(blurred, q + ivec2(-1, 1)).a * taps.w) >> 8;
  a = min(255, (a * strength) >> 8);
  ivec4 g = mul255(mul255(ivec4(color.rgb, 255), color.a), a);
  ivec4 o;
  if (mode == 0) o = over8(s, g);
  else if (mode == 1) o = mul255(g, 255 - s.a);
  else if (mode == 2) o = g;
  else if (mode == 3) o = ivec4((mul255(g, s.a) + mul255(s, 255 - g.a)).rgb, s.a);
  else o = mul255(g, s.a);
  fragColor = vec4(o) / 255.0;
}`;

/** A Flash colour matrix (4 x 5, offsets in 0..1) on straight colour. */
const MATRIX_FRAG = /* glsl */ `${AREA}
uniform sampler2D src;
uniform float m[20];
void main() {
  vec4 s = texelFetch(src, ivec2(gl_FragCoord.xy), 0);
  vec4 c = vec4(s.a > 0.0 ? s.rgb / s.a : vec3(0.0), s.a);
  vec4 o = clamp(vec4(
    dot(vec4(m[0], m[1], m[2], m[3]), c) + m[4],
    dot(vec4(m[5], m[6], m[7], m[8]), c) + m[9],
    dot(vec4(m[10], m[11], m[12], m[13]), c) + m[14],
    dot(vec4(m[15], m[16], m[17], m[18]), c) + m[19]), 0.0, 1.0);
  fragColor = vec4(o.rgb * o.a, o.a);
}`;

/** A copy of the target below a group into a target with a margin (`shift`, as FRAG_COMP). */
const COPY_AREA_FRAG = /* glsl */ `uniform sampler2D src; uniform int shift;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) - shift, s = textureSize(src, 0);
  fragColor = p.x < 0 || p.y < 0 || p.x >= s.x || p.y >= s.y ? vec4(0.0) : texelFetch(src, p, 0);
}`;

/** The copy of the target under a group for FRAG_COMP (FSPass body, into a target of the group size). `src`: the
 *  target, `shift` as in COPY_AREA_FRAG. In the normal blend (`mode` 0) FRAG_COMP reads the copy only where the
 *  group `grp` (with its colour transform, `srcDiv` as in FRAG_COMP) is not 0 and its alpha is not 255, so the copy
 *  leaves the other texels out. */
const COMP_COPY_FRAG = /* glsl */ `uniform sampler2D src;
uniform int shift;
uniform sampler2D grp;
uniform int srcDiv;
uniform int mode;
uniform bool cx;
${CX}
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  if (mode == 0) {
    vec4 s = texelFetch(grp, q / srcDiv, 0);
    if (fade > 0) s = faded(s);
    else if (cx) s = cxFloat(s);
    ivec4 si = ivec4(s * 255.0 + 0.5);
    if (si == ivec4(0) || si.a == 255) discard;
  }
  ivec2 p = q - shift, z = textureSize(src, 0);
  fragColor = p.x < 0 || p.y < 0 || p.x >= z.x || p.y >= z.y ? vec4(0.0) : texelFetch(src, p, 0);
}`;

/** The composition target into the scene's target: the SS x SS samples of each px averaged (MEAN_PX), alpha divided
 *  out, sRGB decoded. */
const OUT_FRAG = /* glsl */ `
uniform sampler2D src;
${MEAN_PX}
void main() {
  vec4 c = vec4(meanPx(src, ivec2(gl_FragCoord.xy) * ${SS})) / 255.0;
  vec3 s = c.a > 0.0 ? clamp(c.rgb / c.a, 0.0, 1.0) : vec3(0.0);
  fragColor = vec4(mix(s / 12.92, pow((s + 0.055) / 1.055, vec3(2.4)), step(0.04045, s)), c.a);
}`;

export {
  BLEND_MODE, ADD,
  VERT_BOX, VERT_RECT, VERT_RUN, VERT_WARP,
  FRAG_NONE, FRAG_RUN, FRAG_FLAT, FRAG_FLATB, FRAG_PAINT, FRAG_PXPAINT, FRAG_COMP, FRAG_SAMPLES,
  BITMAP_FRAG, SAMPLES_FRAG, WARP_FRAG, BLOCK, BLOCK_FRAG, BOX_FRAG, SHADOW_FRAG, MATRIX_FRAG, COPY_AREA_FRAG, COMP_COPY_FRAG, OUT_FRAG,
};
