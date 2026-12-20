/**
 * Skinning (spec 038, research R5). Work is done in image space measured in
 * image heights: a point at image fraction (u, v) sits at (u·aspect, v), so
 * distances and rotations are not squashed by the image's aspect ratio.
 *
 * Weights depend only on the bones, the mesh density and the aspect ratio, so
 * they are cached; positions are a closed form of the pose, recomputed per
 * frame. Nothing carries between frames.
 */
import type { Bone } from "./bones.js";

/** Weight that keeps points far from every bone in place. */
export const REST_WEIGHT = 0.05;

/** A 2D affine map: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export interface Rig {
  cols: number;
  rows: number;
  aspect: number;
  bones: Bone[];
  /** Rest positions, (X, Y) pairs in image heights, row by row. */
  rest: Float64Array;
  /** Per point, one weight per bone then the rest weight; normalised to sum to 1. */
  weights: Float64Array;
}

const CACHE_LIMIT = 32;
const cache = new Map<string, Rig>();

/** Distance from p to the segment a–b. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** The mesh and its weights for these bones, density and aspect ratio (cached). */
export function buildRig(bonesKey: string, bones: Bone[], cols: number, rows: number, aspect: number): Rig {
  const key = `${bonesKey}|${cols}|${rows}|${aspect}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const n = cols * rows, nb = bones.length, stride = nb + 1;
  const rest = new Float64Array(n * 2);
  const weights = new Float64Array(n * stride);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const X = (i / (cols - 1)) * aspect, Y = j / (rows - 1);
      rest[k * 2] = X;
      rest[k * 2 + 1] = Y;
      let sum = REST_WEIGHT;
      for (let b = 0; b < nb; b++) {
        const bone = bones[b];
        const dist = segmentDistance(X, Y, bone.x0 * aspect, bone.y0, bone.x1 * aspect, bone.y1);
        const w = Math.exp(-((dist / bone.radius) ** 2));
        weights[k * stride + b] = w;
        sum += w;
      }
      weights[k * stride + nb] = REST_WEIGHT;
      for (let b = 0; b <= nb; b++) weights[k * stride + b] /= sum;
    }
  }
  const rig: Rig = { cols, rows, aspect, bones, rest, weights };
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(key, rig);
  return rig;
}

/** m ∘ n: apply n, then m. */
export function compose(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * A bone's own move, about its rest start: stretch along its axis by
 * (1 + stretch), then rotate by `degrees`.
 */
function localTransform(bone: Bone, aspect: number, degrees: number, stretch: number): Affine {
  const sx = bone.x0 * aspect, sy = bone.y0;
  const ax = bone.x1 * aspect - sx, ay = bone.y1 - sy;
  const len = Math.hypot(ax, ay);
  // Stretch along the unit axis u: I + s·u·uᵀ (none for a zero-length bone).
  let S: Affine = IDENTITY;
  if (len > 0 && stretch !== 0) {
    const ux = ax / len, uy = ay / len;
    S = [1 + stretch * ux * ux, stretch * ux * uy, stretch * ux * uy, 1 + stretch * uy * uy, 0, 0];
  }
  const r = (degrees * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  const R: Affine = [cos, sin, -sin, cos, 0, 0];
  const toOrigin: Affine = [1, 0, 0, 1, -sx, -sy];
  const back: Affine = [1, 0, 0, 1, sx, sy];
  return compose(back, compose(R, compose(S, toOrigin)));
}

/** Each bone's transform, parent first (parents are always listed earlier). */
export function boneTransforms(rig: Rig, rotation: (slot: number) => number, stretch: (slot: number) => number): Affine[] {
  const out: Affine[] = [];
  for (const bone of rig.bones) {
    const local = localTransform(bone, rig.aspect, rotation(bone.slot), stretch(bone.slot));
    out.push(bone.parent >= 0 ? compose(out[bone.parent], local) : local);
  }
  return out;
}

/** Posed positions (X, Y) for every mesh point: the weighted blend of each bone's move and the rest position. */
export function posePoints(rig: Rig, transforms: Affine[], out?: Float64Array): Float64Array {
  const n = rig.cols * rig.rows, nb = rig.bones.length, stride = nb + 1;
  const pts = out ?? new Float64Array(n * 2);
  for (let k = 0; k < n; k++) {
    const X = rig.rest[k * 2], Y = rig.rest[k * 2 + 1];
    const wr = rig.weights[k * stride + nb];
    let x = wr * X, y = wr * Y;
    for (let b = 0; b < nb; b++) {
      const w = rig.weights[k * stride + b];
      if (w === 0) continue;
      const m = transforms[b];
      x += w * (m[0] * X + m[2] * Y + m[4]);
      y += w * (m[1] * X + m[3] * Y + m[5]);
    }
    pts[k * 2] = x;
    pts[k * 2 + 1] = y;
  }
  return pts;
}
