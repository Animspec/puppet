/**
 * A seam-free software triangle rasteriser (puppet spec 001).
 *
 * Fills affine-textured triangles into an RGBA buffer in plain JavaScript, so
 * no platform rasteriser decides edge coverage:
 *
 * - Coverage: integer edge functions on a fixed-point grid (SUB subpixel
 *   steps per pixel), sampled at pixel centres. A pixel centre exactly on an
 *   edge belongs to the triangle for which that edge's direction is "owned";
 *   the neighbour sharing the edge sees it reversed, so exactly one of them
 *   fills the pixel. No seams, no double fills, folds included.
 * - Sampling: `nearest` copies one texel; `bilinear` blends four in
 *   premultiplied alpha, with texels outside the image transparent.
 * - Compositing: source-over, in triangle order.
 * - Determinism: integer arithmetic for coverage; `+ - * /`, `Math.floor` and
 *   `Math.round` on doubles for sampling, which JavaScript defines exactly.
 *
 * Independent of animspec and of any canvas: buffers are `{ data, width, height }`.
 */

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A source image prepared once: straight and premultiplied RGBA. */
export interface Source {
  width: number;
  height: number;
  straight: Uint8ClampedArray;
  premul: Uint8ClampedArray;
}

export type Sampling = "nearest" | "bilinear";

/** Subpixel steps per pixel (8 bits). */
const SUB = 256;

/** Prepare a source image (straight RGBA) for sampling. */
export function prepareSource(img: Pixels): Source {
  const n = img.width * img.height * 4;
  const straight = new Uint8ClampedArray(img.data.subarray(0, n));
  const premul = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i += 4) {
    const a = straight[i + 3];
    premul[i] = Math.round((straight[i] * a) / 255);
    premul[i + 1] = Math.round((straight[i + 1] * a) / 255);
    premul[i + 2] = Math.round((straight[i + 2] * a) / 255);
    premul[i + 3] = a;
  }
  return { width: img.width, height: img.height, straight, premul };
}

/** Composite one premultiplied colour over a straight-alpha pixel of `d`. */
function over(d: Uint8ClampedArray, o: number, pr: number, pg: number, pb: number, pa: number): void {
  if (pa <= 0) return;
  const da = d[o + 3];
  if (da === 0 || pa >= 255) {
    // Onto an empty pixel, or fully opaque: the sample replaces it.
    d[o] = Math.round((pr * 255) / pa);
    d[o + 1] = Math.round((pg * 255) / pa);
    d[o + 2] = Math.round((pb * 255) / pa);
    d[o + 3] = Math.round(pa);
    return;
  }
  // Source-over in premultiplied space, then back to straight alpha.
  const k = 1 - pa / 255;
  const dr = (d[o] * da) / 255, dg = (d[o + 1] * da) / 255, db = (d[o + 2] * da) / 255;
  const ra = pa + da * k;
  d[o] = Math.round(((pr + dr * k) * 255) / ra);
  d[o + 1] = Math.round(((pg + dg * k) * 255) / ra);
  d[o + 2] = Math.round(((pb + db * k) * 255) / ra);
  d[o + 3] = Math.round(ra);
}

/**
 * Fill one triangle. `d` is the destination triangle in buffer px; `s` the
 * matching source triangle in source px.
 */
export function fillTriangle(
  dst: Pixels,
  src: Source,
  d: readonly [number, number, number, number, number, number],
  s: readonly [number, number, number, number, number, number],
  sampling: Sampling,
): void {
  // Fixed-point corners.
  let x0 = Math.round(d[0] * SUB), y0 = Math.round(d[1] * SUB);
  let x1 = Math.round(d[2] * SUB), y1 = Math.round(d[3] * SUB);
  let x2 = Math.round(d[4] * SUB), y2 = Math.round(d[5] * SUB);
  let u0 = s[0], v0 = s[1], u1 = s[2], v1 = s[3], u2 = s[4], v2 = s[5];
  // Twice the signed area; normalise the winding so it is positive.
  let area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (area === 0) return;
  if (area < 0) {
    [x1, x2] = [x2, x1];
    [y1, y2] = [y2, y1];
    [u1, u2] = [u2, u1];
    [v1, v2] = [v2, v1];
    area = -area;
  }
  // Pixel bounding box, clamped to the buffer.
  const W = dst.width, H = dst.height;
  const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2) / SUB));
  const maxX = Math.min(W - 1, Math.floor(Math.max(x0, x1, x2) / SUB));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2) / SUB));
  const maxY = Math.min(H - 1, Math.floor(Math.max(y0, y1, y2) / SUB));
  if (minX > maxX || minY > maxY) return;

  // Edge e from corner a to corner b: E(p) = (b.x - a.x)(p.y - a.y) - (b.y - a.y)(p.x - a.x),
  // positive inside. On the edge (E = 0) the pixel is the triangle's only if
  // the edge direction is owned; the reversed edge of a neighbour is not.
  const owned = (ax: number, ay: number, bx: number, by: number) => by - ay < 0 || (by - ay === 0 && bx - ax > 0);
  const bias0 = owned(x1, y1, x2, y2) ? 0 : 1; // edge 1→2 (opposite corner 0)
  const bias1 = owned(x2, y2, x0, y0) ? 0 : 1; // edge 2→0
  const bias2 = owned(x0, y0, x1, y1) ? 0 : 1; // edge 0→1
  // E at the first pixel centre, and its steps per pixel in x and y.
  const px0 = minX * SUB + SUB / 2, py0 = minY * SUB + SUB / 2;
  const E = (ax: number, ay: number, bx: number, by: number) => (bx - ax) * (py0 - ay) - (by - ay) * (px0 - ax);
  let row0 = E(x1, y1, x2, y2), row1 = E(x2, y2, x0, y0), row2 = E(x0, y0, x1, y1);
  const dx0 = -(y2 - y1) * SUB, dy0 = (x2 - x1) * SUB;
  const dx1 = -(y0 - y2) * SUB, dy1 = (x0 - x2) * SUB;
  const dx2 = -(y1 - y0) * SUB, dy2 = (x1 - x0) * SUB;

  // The source point as a linear function of the pixel centre (barycentric
  // weights are E_i / area): u = uA + uX·x + uY·y in pixel units.
  const inv = 1 / area;
  const uX = (dx0 * u0 + dx1 * u1 + dx2 * u2) * inv, vX = (dx0 * v0 + dx1 * v1 + dx2 * v2) * inv;
  const uY = (dy0 * u0 + dy1 * u1 + dy2 * u2) * inv, vY = (dy0 * v0 + dy1 * v1 + dy2 * v2) * inv;
  const uA = (row0 * u0 + row1 * u1 + row2 * u2) * inv, vA = (row0 * v0 + row1 * v1 + row2 * v2) * inv;

  const out = dst.data, SW = src.width, SH = src.height;
  const straight = src.straight, premul = src.premul;
  const nearest = sampling === "nearest";
  for (let y = minY; y <= maxY; y++, row0 += dy0, row1 += dy1, row2 += dy2) {
    let e0 = row0, e1 = row1, e2 = row2;
    const yy = y - minY;
    // Source point at this row's first pixel; stepped by (uX, vX) per pixel.
    let u = uA + uY * yy, v = vA + vY * yy;
    let o = (y * W + minX) * 4;
    for (let x = minX; x <= maxX; x++, e0 += dx0, e1 += dx1, e2 += dx2, u += uX, v += vX, o += 4) {
      if (e0 < bias0 || e1 < bias1 || e2 < bias2) continue;
      if (nearest) {
        const tx = Math.floor(u), ty = Math.floor(v);
        if (tx < 0 || ty < 0 || tx >= SW || ty >= SH) continue;
        const t = (ty * SW + tx) * 4, a = straight[t + 3];
        if (a === 0) continue;
        if (a === 255 || out[o + 3] === 0) {
          out[o] = straight[t];
          out[o + 1] = straight[t + 1];
          out[o + 2] = straight[t + 2];
          out[o + 3] = a;
        } else {
          over(out, o, premul[t], premul[t + 1], premul[t + 2], a);
        }
        continue;
      }
      // Bilinear, about texel centres; texels outside the image are transparent.
      const fu = u - 0.5, fv = v - 0.5;
      const tx = Math.floor(fu), ty = Math.floor(fv);
      if (tx < -1 || ty < -1 || tx >= SW || ty >= SH) continue;
      const ax = fu - tx, ay = fv - ty, bx = 1 - ax, by = 1 - ay;
      let r: number, g: number, b: number, a: number;
      if (tx >= 0 && ty >= 0 && tx + 1 < SW && ty + 1 < SH) {
        // Interior: all four texels exist.
        const t00 = (ty * SW + tx) * 4, t10 = t00 + 4, t01 = t00 + SW * 4, t11 = t01 + 4;
        const w00 = bx * by, w10 = ax * by, w01 = bx * ay, w11 = ax * ay;
        r = premul[t00] * w00 + premul[t10] * w10 + premul[t01] * w01 + premul[t11] * w11;
        g = premul[t00 + 1] * w00 + premul[t10 + 1] * w10 + premul[t01 + 1] * w01 + premul[t11 + 1] * w11;
        b = premul[t00 + 2] * w00 + premul[t10 + 2] * w10 + premul[t01 + 2] * w01 + premul[t11 + 2] * w11;
        a = premul[t00 + 3] * w00 + premul[t10 + 3] * w10 + premul[t01 + 3] * w01 + premul[t11 + 3] * w11;
      } else {
        r = g = b = a = 0;
        for (let k = 0; k < 4; k++) {
          const cx = tx + (k & 1), cy = ty + (k >> 1);
          if (cx < 0 || cy < 0 || cx >= SW || cy >= SH) continue;
          const w = (k & 1 ? ax : bx) * (k >> 1 ? ay : by);
          const t = (cy * SW + cx) * 4;
          r += premul[t] * w;
          g += premul[t + 1] * w;
          b += premul[t + 2] * w;
          a += premul[t + 3] * w;
        }
      }
      if (a <= 0) continue;
      if (a >= 254.5 || out[o + 3] === 0) {
        // The sample replaces the pixel (opaque, or onto an empty pixel).
        const k = 255 / a;
        out[o] = Math.round(r * k);
        out[o + 1] = Math.round(g * k);
        out[o + 2] = Math.round(b * k);
        out[o + 3] = Math.round(a);
      } else {
        over(out, o, r, g, b, a);
      }
    }
  }
}

/**
 * Fill a whole mesh: `screen` holds each mesh point's destination in buffer
 * px, (x, y) pairs row by row; source points are the regular grid over the
 * source image. Cells in row order, two triangles each.
 */
export function rasterizeMesh(dst: Pixels, src: Source, cols: number, rows: number, screen: Float64Array, sampling: Sampling): void {
  const sx = (i: number) => (i / (cols - 1)) * src.width;
  const sy = (j: number) => (j / (rows - 1)) * src.height;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const k00 = j * cols + i, k10 = k00 + 1, k01 = k00 + cols, k11 = k01 + 1;
      const X = (k: number) => screen[k * 2], Y = (k: number) => screen[k * 2 + 1];
      fillTriangle(dst, src, [X(k00), Y(k00), X(k10), Y(k10), X(k11), Y(k11)], [sx(i), sy(j), sx(i + 1), sy(j), sx(i + 1), sy(j + 1)], sampling);
      fillTriangle(dst, src, [X(k00), Y(k00), X(k11), Y(k11), X(k01), Y(k01)], [sx(i), sy(j), sx(i + 1), sy(j + 1), sx(i), sy(j + 1)], sampling);
    }
  }
}
