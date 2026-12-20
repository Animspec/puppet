import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBones } from "../src/bones.ts";
import { buildRig, boneTransforms, posePoints, REST_WEIGHT } from "../src/skin.ts";

const BONES = "upper 0.5 0.1 0.5 0.5 0.12 -;lower 0.5 0.5 0.5 0.9 0.12 upper;far 0.05 0.05 0.1 0.05 0.03 -";
const rig = () => buildRig(BONES, parseBones(BONES), 9, 11, 0.5);
const zero = () => 0;

test("all poses at zero leave every point at rest", () => {
  const r = rig();
  const pts = posePoints(r, boneTransforms(r, zero, zero));
  for (let k = 0; k < pts.length; k++) assert.ok(Math.abs(pts[k] - r.rest[k]) < 1e-12);
});

test("weights sum to 1 and include the rest weight", () => {
  const r = rig();
  const stride = r.bones.length + 1;
  for (let k = 0; k < r.cols * r.rows; k++) {
    let s = 0;
    for (let b = 0; b < stride; b++) s += r.weights[k * stride + b];
    assert.ok(Math.abs(s - 1) < 1e-12);
    assert.ok(r.weights[k * stride + stride - 1] > 0);
  }
  assert.ok(REST_WEIGHT > 0 && REST_WEIGHT < 0.1);
});

test("a point at the end of a bone turns with that bone", () => {
  const r = rig();
  // Mesh point on the 'lower' bone near its end: column 4 of 9 (u = 0.5), row 9 of 11 (v = 0.9).
  const k = 9 * r.cols + 4;
  const pts = posePoints(r, boneTransforms(r, (s) => (s === 1 ? 90 : 0), zero));
  const restX = r.rest[k * 2], restY = r.rest[k * 2 + 1];
  // Rotating 'lower' by 90° about its start (0.25, 0.5) swings the point sideways.
  assert.ok(Math.abs(pts[k * 2] - restX) > 0.2, "x moved");
  assert.ok(Math.abs(pts[k * 2 + 1] - restY) > 0.2, "y moved");
});

test("a child bone inherits its parent's rotation", () => {
  const r = rig();
  const t = boneTransforms(r, (s) => (s === 0 ? 30 : 0), zero);
  // 'lower' has no rotation of its own but follows 'upper'.
  assert.deepEqual(t[1].map((v) => +v.toFixed(12)), t[0].map((v) => +v.toFixed(12)));
});

test("a point more than three radii from every bone barely moves", () => {
  // Square image: the bottom-right corner is over four radii from the nearest bone.
  const r = buildRig(BONES, parseBones(BONES), 9, 11, 1);
  const k = 10 * r.cols + 8;
  const pts = posePoints(r, boneTransforms(r, () => 45, zero));
  assert.ok(Math.hypot(pts[k * 2] - r.rest[k * 2], pts[k * 2 + 1] - r.rest[k * 2 + 1]) < 0.05);
});

test("the rig cache returns the same object for the same key", () => {
  assert.equal(rig(), rig());
});

test("stretch lengthens along the bone's axis", () => {
  const r = rig();
  const k = 9 * r.cols + 4;
  const pts = posePoints(r, boneTransforms(r, zero, (s) => (s === 1 ? 0.5 : 0)));
  assert.ok(pts[k * 2 + 1] > r.rest[k * 2 + 1] + 0.05, "point moved further down");
  assert.ok(Math.abs(pts[k * 2] - r.rest[k * 2]) < 1e-9, "no sideways move");
});

import { grow, OVERLAP } from "../src/draw.ts";

test("grow moves every edge outward by OVERLAP; a capped sliver's edges by about that", () => {
  // Distance from point p to the line through a and b.
  const dist = (ax: number, ay: number, bx: number, by: number, px: number, py: number) =>
    Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / Math.hypot(bx - ax, by - ay);
  const cases: Array<[readonly [number, number, number, number, number, number], number, number]> = [
    [[0, 0, 20, 0, 20, 22], OVERLAP, OVERLAP], // mesh-cell triangles: exact
    [[0, 0, 20, 22, 0, 22], OVERLAP, OVERLAP],
    [[0, 0, 30, 1, 5, 4], OVERLAP * 0.5, OVERLAP * 1.5], // a sliver, sharp corners capped
  ];
  for (const [t, lo, hi] of cases) {
    const g = grow(t);
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      // How far the original edge's midpoint is from the grown edge.
      const mx = (t[i * 2] + t[j * 2]) / 2, my = (t[i * 2 + 1] + t[j * 2 + 1]) / 2;
      const moved = dist(g[i * 2], g[i * 2 + 1], g[j * 2], g[j * 2 + 1], mx, my);
      assert.ok(moved >= lo - 1e-9 && moved <= hi + 1e-9, `edge ${i} of ${t}: ${moved}`);
    }
  }
});

import { foldedCells } from "../src/draw.ts";

/** A cols × rows grid of screen points, 10 px apart. */
const grid = (cols: number, rows: number) => {
  const s = new Float64Array(cols * rows * 2);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { s[(j * cols + i) * 2] = i * 10; s[(j * cols + i) * 2 + 1] = j * 10; }
  return s;
};

test("an unfolded mesh has no folded cells", () => {
  assert.ok(foldedCells(6, 6, grid(6, 6)).every((v) => v === 0));
});

test("a turned-over cell and the cells overlapping it are marked, far cells are not", () => {
  const s = grid(6, 6);
  // Push point (3, 3) left past (2, 3): the cells around it turn over.
  s[(3 * 6 + 3) * 2] = 15;
  const m = foldedCells(6, 6, s);
  const at = (i: number, j: number) => m[j * 5 + i];
  assert.equal(at(2, 2), 1);
  assert.equal(at(1, 2), 1, "a grid neighbour overlapping the fold");
  assert.equal(at(4, 4), 0, "a far cell");
});
