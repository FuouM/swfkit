// The whole-number and 16.16 fixed point helpers of the Flash plugin, shared by the rasterisers.

/** Rounds to the nearest whole number, a half to even (the float to int conversion of the plugin). A value from -0.5
 *  up to 0 gives +0. */
export function rint(v: number): number {
  const fl = Math.floor(v), d = v - fl;
  return d > 0.5 || (d === 0.5 && fl % 2 !== 0) ? fl + 1 : fl;
}

/** `rint` of a finite `v` with |v| < 2^51, without branches: the sum with 1.5 * 2^52 has no bits for a fraction, so
 *  it rounds a half to even. -0 gives +0. */
export function rintSmall(v: number): number {
  return v + 6755399441055744 - 6755399441055744;
}

/** The plugin's fast length of a vector: the longer part plus half the shorter. */
export function fastLen(dx: number, dy: number): number {
  dx = Math.abs(dx); dy = Math.abs(dy);
  return dy - (Math.min(dx, dy) >> 1) + dx;
}

/** 16.16 fixed point product, rounded. */
export function fixMul(a: number, b: number): number {
  return Math.floor((a * b + 0x8000) / 65536);
}
