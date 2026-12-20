/**
 * Drawing the bent mesh (spec 038, research R4). Each mesh cell is two
 * triangles; each triangle is a clipped affine image draw. Every edge of the
 * clip is moved outward by OVERLAP px so neighbours overlap and no background
 * shows through the seams.
 *
 * The host's context may already carry a transform (the spec camera), so this
 * only ever multiplies onto it, inside save/restore.
 */

/** How far each edge of a triangle's clip is moved outward, in px. */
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

/** A corner may move at most this many OVERLAPs (thin slivers would otherwise spike). */
const MITER_LIMIT = 4;

/**
 * The triangle grown by OVERLAP px: each edge moved outward along its own
 * normal, corners where the moved edges meet (capped by MITER_LIMIT). Moving
 * corners away from the centroid instead moves sharp corners' edges by far
 * less than OVERLAP, and anti-aliased neighbours then leave a faint seam.
 */
export function grow(t: readonly [number, number, number, number, number, number]): [number, number, number, number, number, number] {
  const px = [t[0], t[2], t[4]], py = [t[1], t[3], t[5]];
  // Orientation, so "outward" is the same side for every edge.
  const area = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
  const sign = area > 0 ? 1 : -1;
  // Outward unit normal of edge i (from corner i to corner i+1).
  const nx: number[] = [], ny: number[] = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, ex = px[j] - px[i], ey = py[j] - py[i], len = Math.hypot(ex, ey) || 1;
    nx.push((sign * ey) / len);
    ny.push((-sign * ex) / len);
  }
  const out: number[] = [];
  for (let i = 0; i < 3; i++) {
    // Corner i joins edge i-1 and edge i: move it by OVERLAP·(n1 + n2)/(1 + n1·n2).
    const a = (i + 2) % 3, b = i;
    const dot = nx[a] * nx[b] + ny[a] * ny[b];
    let mx = (nx[a] + nx[b]) / Math.max(1e-6, 1 + dot), my = (ny[a] + ny[b]) / Math.max(1e-6, 1 + dot);
    const m = Math.hypot(mx, my);
    if (m > MITER_LIMIT) {
      mx *= MITER_LIMIT / m;
      my *= MITER_LIMIT / m;
    }
    out.push(px[i] + mx * OVERLAP, py[i] + my * OVERLAP);
  }
  return out as [number, number, number, number, number, number];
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
  const [ax, ay, bx, by, ex, ey] = grow(d);
  // The whole image under the clip: a source sub-rectangle would fade to
  // transparent at its edges when smoothed, and two faded edges stacked over
  // the background show as a seam. The clip keeps the fill to the triangle.
  const w = image.width, h = image.height;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(ex, ey);
  ctx.closePath();
  ctx.clip();
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
  ctx.drawImage(image, 0, 0, w, h, 0, 0, w, h);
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
  const p = (k: number) => [screen[k * 2], screen[k * 2 + 1]] as const;
  const cell = (i: number, j: number) => {
    const k00 = j * cols + i, k10 = k00 + 1, k01 = k00 + cols, k11 = k01 + 1;
    const [x00, y00] = p(k00), [x10, y10] = p(k10), [x01, y01] = p(k01), [x11, y11] = p(k11);
    drawTriangle(ctx, image, [sx(i), sy(j), sx(i + 1), sy(j), sx(i + 1), sy(j + 1)], [x00, y00, x10, y10, x11, y11]);
    drawTriangle(ctx, image, [sx(i), sy(j), sx(i + 1), sy(j + 1), sx(i), sy(j + 1)], [x00, y00, x11, y11, x01, y01]);
  };
  ctx.save();
  ctx.imageSmoothingEnabled = smooth;
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) cell(i, j);
  // Where the mesh folds over itself, the folded strip's edges land on one
  // another and each pixel there is only partly covered by every triangle, so
  // a faint line shows. Drawing the folded cells and every cell overlapping
  // them a second time raises that coverage (a becomes 1 - (1 - a)²). Folds
  // are rare, so the second pass is small.
  const again = foldedCells(cols, rows, screen);
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) if (again[j * (cols - 1) + i]) cell(i, j);
  ctx.restore();
}

/** Below this area (px²) a triangle counts as folded flat. */
const FLAT = 1;

/**
 * Cells whose triangles are turned over or folded flat, plus every cell whose
 * on-screen box meets one of theirs: a mask over the (cols - 1) × (rows - 1) cells.
 */
export function foldedCells(cols: number, rows: number, screen: Float64Array): Uint8Array {
  const cw = cols - 1, ch = rows - 1;
  const folded = new Uint8Array(cw * ch);
  const area = (a: number, b: number, c: number) =>
    (screen[b * 2] - screen[a * 2]) * (screen[c * 2 + 1] - screen[a * 2 + 1]) -
    (screen[c * 2] - screen[a * 2]) * (screen[b * 2 + 1] - screen[a * 2 + 1]);
  let any = false;
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const k00 = j * cols + i, k10 = k00 + 1, k01 = k00 + cols, k11 = k01 + 1;
      // At rest both triangles have positive area (y down, corners clockwise on screen).
      if (area(k00, k10, k11) < FLAT * 2 || area(k00, k11, k01) < FLAT * 2) {
        folded[j * cw + i] = 1;
        any = true;
      }
    }
  }
  const out = new Uint8Array(cw * ch);
  if (!any) return out;
  // Each cell's on-screen box, padded by the triangles' growth.
  const box = new Float64Array(cw * ch * 4);
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const ks = [j * cols + i, j * cols + i + 1, (j + 1) * cols + i, (j + 1) * cols + i + 1];
      const xs = ks.map((k) => screen[k * 2]), ys = ks.map((k) => screen[k * 2 + 1]);
      const c = (j * cw + i) * 4, pad = OVERLAP * 4 + 1;
      box[c] = Math.min(...xs) - pad;
      box[c + 1] = Math.min(...ys) - pad;
      box[c + 2] = Math.max(...xs) + pad;
      box[c + 3] = Math.max(...ys) + pad;
    }
  }
  // A folded cell and every cell whose box meets its box: everything that can share its pixels.
  const n = cw * ch;
  for (let f = 0; f < n; f++) {
    if (!folded[f]) continue;
    const fc = f * 4;
    for (let c = 0; c < n; c++) {
      const cc = c * 4;
      if (box[cc] <= box[fc + 2] && box[cc + 2] >= box[fc] && box[cc + 1] <= box[fc + 3] && box[cc + 3] >= box[fc + 1]) out[c] = 1;
    }
  }
  return out;
}
