/**
 * Cloth sway (spec 038, research R6): a horizontal offset for points below
 * `swayFrom`, a closed form of time and the bound values, so any frame renders
 * on its own:
 *
 *   swayAmount × k² × (sin(2π·sway·t) + 0.5·sin(2π·sway2·t + 1))
 *
 * `k` is the point's rest depth below `swayFrom`, as a fraction of the height
 * left below it (0 at `swayFrom`, 1 at the bottom). A component whose
 * frequency is 0 contributes nothing. `swayAmount` is a fraction of the image
 * width.
 */

export interface SwayParams {
  sway: number;
  sway2: number;
  swayFrom: number;
  swayAmount: number;
}

/** The time-dependent part, the same for every point of a frame. */
export function swayWave(p: SwayParams, t: number): number {
  const a = p.sway > 0 ? Math.sin(2 * Math.PI * p.sway * t) : 0;
  const b = p.sway2 > 0 ? 0.5 * Math.sin(2 * Math.PI * p.sway2 * t + 1) : 0;
  return a + b;
}

/** The horizontal offset, in image-width fractions, of a point at rest height `v` (image-height fraction). */
export function swayOffset(p: SwayParams, t: number, v: number): number {
  const left = 1 - p.swayFrom;
  if (!(left > 0) || v <= p.swayFrom || p.swayAmount === 0) return 0;
  const k = Math.min(1, (v - p.swayFrom) / left);
  return p.swayAmount * k * k * swayWave(p, t);
}

/**
 * Add the sway to posed points in place. `pts` and `rest` are (X, Y) pairs in
 * image heights, X spanning 0..aspect; depth uses each point's rest Y.
 */
export function applySway(pts: Float64Array, rest: Float64Array, p: SwayParams, t: number, aspect: number): void {
  const left = 1 - p.swayFrom;
  if (!(left > 0) || p.swayAmount === 0) return;
  const wave = swayWave(p, t);
  if (wave === 0) return;
  // Image-width fraction to image heights.
  const scale = p.swayAmount * wave * aspect;
  for (let k = 0; k < pts.length; k += 2) {
    const v = rest[k + 1];
    if (v <= p.swayFrom) continue;
    const d = Math.min(1, (v - p.swayFrom) / left);
    pts[k] += scale * d * d;
  }
}
