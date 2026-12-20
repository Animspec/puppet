import { test } from "node:test";
import assert from "node:assert/strict";
import { swayOffset } from "../src/sway.ts";

const P = { sway: 0.4, sway2: 0.9, swayFrom: 0.6, swayAmount: 0.05 };
const T = [0.1, 0.37, 1.25, 2.9];

test("nothing moves at or above swayFrom", () => {
  for (const t of T) for (const v of [0, 0.3, 0.6]) assert.equal(swayOffset(P, t, v), 0);
});

test("the offset grows with depth below swayFrom", () => {
  for (const t of T) {
    const vals = [0.65, 0.75, 0.9, 1].map((v) => Math.abs(swayOffset(P, t, v)));
    for (let i = 1; i < vals.length; i++) assert.ok(vals[i] > vals[i - 1], `t ${t}: ${vals}`);
  }
});

test("both frequencies at 0 means no sway; one at 0 contributes nothing", () => {
  for (const t of T) assert.equal(swayOffset({ ...P, sway: 0, sway2: 0 }, t, 1), 0);
  // Only sway2: the same as a full sway minus the first component.
  const t = 0.37, only2 = swayOffset({ ...P, sway: 0 }, t, 1);
  assert.ok(Math.abs(only2 - 0.05 * 0.5 * Math.sin(2 * Math.PI * 0.9 * t + 1)) < 1e-15);
});

test("the offset is linear in swayAmount", () => {
  for (const t of T) assert.ok(Math.abs(swayOffset({ ...P, swayAmount: 0.1 }, t, 0.9) - 2 * swayOffset(P, t, 0.9)) < 1e-15);
});

test("the same time always gives the same offset, and time changes it", () => {
  assert.equal(swayOffset(P, 1.25, 0.9), swayOffset(P, 1.25, 0.9));
  assert.notEqual(swayOffset(P, 1.25, 0.9), swayOffset(P, 1.3, 0.9));
});

test("swayFrom at the bottom leaves nothing to sway", () => {
  assert.equal(swayOffset({ ...P, swayFrom: 1 }, 0.37, 1), 0);
});

import { applySway } from "../src/sway.ts";

test("applySway moves points by swayOffset, in image heights", () => {
  const aspect = 0.5, rest = new Float64Array([0.1, 0.2, 0.3, 0.7, 0.25, 0.95]);
  const pts = new Float64Array(rest);
  applySway(pts, rest, P, 0.37, aspect);
  for (let k = 0; k < rest.length; k += 2) {
    assert.ok(Math.abs(pts[k] - (rest[k] + swayOffset(P, 0.37, rest[k + 1]) * aspect)) < 1e-15);
    assert.equal(pts[k + 1], rest[k + 1], "y never changes");
  }
});
