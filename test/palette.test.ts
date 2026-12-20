import { test } from "node:test";
import assert from "node:assert/strict";
import { rgbOf, paletteCandidates, mapToPalette } from "../src/palette.ts";

test("palette colours parse like core: names, 3- and 6-digit hex", () => {
  assert.deepEqual(rgbOf("white"), [255, 255, 255]);
  assert.deepEqual(rgbOf("black"), [0, 0, 0]);
  assert.deepEqual(rgbOf("#ff8000"), [255, 128, 0]);
  assert.deepEqual(rgbOf("#abc"), [0xaa, 0xbb, 0xcc]);
  assert.deepEqual(rgbOf("nonsense"), [0, 0, 0]);
});

test("candidates are deduplicated, in bg, fg, accent, roles-by-name order", () => {
  const c = paletteCandidates({ bg: "black", fg: "white", accent: "white", roles: { skin: "#ff0000", hair: "#00ff00" } });
  assert.deepEqual(c, [[0, 0, 0], [255, 255, 255], [0, 255, 0], [255, 0, 0]]);
});

test("mapping leaves only exact palette colours and alpha 0 or 255", () => {
  const px = new Uint8ClampedArray([224, 192, 64, 255, 30, 30, 30, 200, 250, 250, 250, 127, 10, 240, 10, 128]);
  mapToPalette(px, paletteCandidates({ bg: "black", fg: "white", accent: "#00ff00" }));
  assert.deepEqual([...px], [255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 0, 0, 255, 0, 255]);
});
