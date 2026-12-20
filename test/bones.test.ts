import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBones } from "../src/bones.ts";

const FIVE = "spine 0.5 0.62 0.5 0.38 0.18 -;neck 0.5 0.38 0.5 0.3 0.08 spine;head 0.5 0.3 0.5 0.12 0.14 neck;arm 0.62 0.36 0.74 0.5 0.08 spine;fore 0.74 0.5 0.8 0.64 0.07 arm";

test("a valid five-bone string parses in order with parents and slots", () => {
  const b = parseBones(FIVE);
  assert.deepEqual(b.map((x) => x.name), ["spine", "neck", "head", "arm", "fore"]);
  assert.deepEqual(b.map((x) => x.parent), [-1, 0, 1, 0, 3]);
  assert.deepEqual(b.map((x) => x.slot), [0, 1, 2, 3, 4]);
  assert.equal(b[3].x1, 0.74);
});

test("an empty string gives no bones", () => {
  assert.deepEqual(parseBones(""), []);
  assert.deepEqual(parseBones(" ; ;"), []);
});

test("wrong field count, non-numeric, zero radius and bad names are skipped, keeping slots", () => {
  const b = parseBones("a 0 0 1 1 0.1;b 0 0 x 1 0.1 -;c 0 0 1 1 0 -;D 0 0 1 1 0.1 -;e 0 0 1 1 0.1 -");
  assert.deepEqual(b.map((x) => [x.name, x.slot]), [["e", 4]]);
});

test("a parent listed later is rejected", () => {
  const b = parseBones("child 0 0 1 1 0.1 root;root 0 0 1 1 0.1 -");
  assert.deepEqual(b.map((x) => x.name), ["root"]);
});

test("a duplicate name is skipped", () => {
  const b = parseBones("a 0 0 1 1 0.1 -;a 0 0 1 1 0.2 -");
  assert.equal(b.length, 1);
  assert.equal(b[0].radius, 0.1);
});

test("entries after the eighth are ignored", () => {
  const nine = Array.from({ length: 9 }, (_, i) => `b${i} 0 0 1 1 0.1 -`).join(";");
  const b = parseBones(nine);
  assert.equal(b.length, 8);
  assert.equal(b.at(-1)!.name, "b7");
});

test("a skipped parent drops its children and grandchildren", () => {
  const b = parseBones("root 0 0 1 1 -1 -;kid 0 0 1 1 0.1 root;grand 0 0 1 1 0.1 kid;other 0 0 1 1 0.1 -");
  assert.deepEqual(b.map((x) => x.name), ["other"]);
});

test("coordinates far outside the image are rejected", () => {
  assert.equal(parseBones("a 5 0 1 1 0.1 -").length, 0);
  assert.equal(parseBones("a -0.2 0 1.3 1 0.1 -").length, 1);
});
