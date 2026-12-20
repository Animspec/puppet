/**
 * Drawing the bent mesh (spec 038, research R4). Each mesh cell is two
 * triangles; each triangle is a clipped affine image draw. The clip is pushed
 * out from the triangle's centroid by OVERLAP px so neighbours overlap and no
 * background shows through the seams.
 *
 * The host's context may already carry a transform (the spec camera), so this
 * only ever multiplies onto it, inside save/restore.
 */

/** How far each triangle's clip is pushed out, in px. */
export const OVERLAP = 0.75;

/** The context calls this module makes (a subset of CanvasRenderingContext2D). */
export interface Ctx2D {
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  clip(): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  drawImage(image: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
  imageSmoothingEnabled: boolean;
}

export interface ImageLike {
  width: number;
  height: number;
}

/**
 * The affine map taking the source triangle (s0, s1, s2) onto the destination
 * (d0, d1, d2), as canvas transform arguments; null when either is degenerate.
 */
export function triangleAffine(
  s: readonly [number, number, number, number, number, number],
  d: readonly [number, number, number, number, number, number],
): [number, number, number, number, number, number] | null {
  const [sx0, sy0, sx1, sy1, sx2, sy2] = s;
  const [dx0, dy0, dx1, dy1, dx2, dy2] = d;
  const ux = sx1 - sx0, uy = sy1 - sy0, vx = sx2 - sx0, vy = sy2 - sy0;
  const det = ux * vy - vx * uy;
  if (Math.abs(det) < 1e-9) return null;
  const px = dx1 - dx0, py = dy1 - dy0, qx = dx2 - dx0, qy = dy2 - dy0;
  if (Math.abs(px * qy - qx * py) < 1e-9) return null;
  // Linear part M = D · S⁻¹, with S = [u v] and D = [p q] as columns.
  const a = (px * vy - qx * uy) / det;
  const c = (qx * ux - px * vx) / det;
  const b = (py * vy - qy * uy) / det;
  const dd = (qy * ux - py * vx) / det;
  const e = dx0 - (a * sx0 + c * sy0);
  const f = dy0 - (b * sx0 + dd * sy0);
  return [a, b, c, dd, e, f];
}

function pushOut(x: number, y: number, cx: number, cy: number): [number, number] {
  const dx = x - cx, dy = y - cy, len = Math.hypot(dx, dy);
  return len > 0 ? [x + (dx / len) * OVERLAP, y + (dy / len) * OVERLAP] : [x, y];
}

/** Draw one source triangle of `image` onto the destination triangle. One counted draw. */
function drawTriangle(
  ctx: Ctx2D,
  image: ImageLike,
  s: readonly [number, number, number, number, number, number],
  d: readonly [number, number, number, number, number, number],
): void {
  const m = triangleAffine(s, d);
  if (!m) return;
  const cx = (d[0] + d[2] + d[4]) / 3, cy = (d[1] + d[3] + d[5]) / 3;
  const [ax, ay] = pushOut(d[0], d[1], cx, cy);
  const [bx, by] = pushOut(d[2], d[3], cx, cy);
  const [ex, ey] = pushOut(d[4], d[5], cx, cy);
  // Only the source triangle's bounding box (padded a pixel), clamped to the image.
  const x0 = Math.max(0, Math.floor(Math.min(s[0], s[2], s[4])) - 1);
  const y0 = Math.max(0, Math.floor(Math.min(s[1], s[3], s[5])) - 1);
  const x1 = Math.min(image.width, Math.ceil(Math.max(s[0], s[2], s[4])) + 1);
  const y1 = Math.min(image.height, Math.ceil(Math.max(s[1], s[3], s[5])) + 1);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(ex, ey);
  ctx.closePath();
  ctx.clip();
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
  ctx.drawImage(image, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

/**
 * Draw the whole bent mesh. `screen` holds each mesh point's destination in
 * px, (x, y) pairs row by row; source points are the regular grid over the image.
 */
export function drawMesh(ctx: Ctx2D, image: ImageLike, cols: number, rows: number, screen: Float64Array, smooth: boolean): void {
  const w = image.width, h = image.height;
  const sx = (i: number) => (i / (cols - 1)) * w;
  const sy = (j: number) => (j / (rows - 1)) * h;
  ctx.save();
  ctx.imageSmoothingEnabled = smooth;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const k00 = j * cols + i, k10 = k00 + 1, k01 = k00 + cols, k11 = k01 + 1;
      const p = (k: number) => [screen[k * 2], screen[k * 2 + 1]] as const;
      const [x00, y00] = p(k00), [x10, y10] = p(k10), [x01, y01] = p(k01), [x11, y11] = p(k11);
      drawTriangle(ctx, image, [sx(i), sy(j), sx(i + 1), sy(j), sx(i + 1), sy(j + 1)], [x00, y00, x10, y10, x11, y11]);
      drawTriangle(ctx, image, [sx(i), sy(j), sx(i + 1), sy(j + 1), sx(i), sy(j + 1)], [x00, y00, x11, y11, x01, y01]);
    }
  }
  ctx.restore();
}
