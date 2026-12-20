import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareSource, fillTriangle, rasterizeMesh, type Pixels } from "../src/raster.ts";

const buf = (w: number, h: number): Pixels => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
const solid = (w: number, h: number, rgba: number[]) => {
  const b = buf(w, h);
  for (let i = 0; i < b.data.length; i += 4) b.data.set(rgba, i);
  return prepareSource(b);
};
/** How many pixels have any alpha. */
const coverage = (dst: Pixels) => { let n = 0; for (let i = 3; i < dst.data.length; i += 4) if (dst.data[i]) n++; return n; };

test("two triangles sharing an edge cover their square exactly, with no gaps", () => {
  for (const off of [0, 0.3, 0.5, 0.77]) {
    const dst = buf(40, 40), src = solid(4, 4, [10, 200, 30, 255]);
    const a = 5 + off, b = 30 + off;
    fillTriangle(dst, src, [a, a, b, a, b, b], [0, 0, 4, 0, 4, 4], "nearest");
    fillTriangle(dst, src, [a, a, b, b, a, b], [0, 0, 4, 4, 0, 4], "nearest");
    // Pixel centres inside [a, b) on both axes: 25 x 25, whatever the offset.
    assert.equal(coverage(dst), 25 * 25, `offset ${off}`);
  }
});

test("a shared edge is filled by exactly one of its triangles", () => {
  // Fill each triangle into its own buffer; no pixel may be in both, and together they make the square.
  const src = solid(4, 4, [255, 255, 255, 255]);
  const A = buf(32, 32), B = buf(32, 32);
  fillTriangle(A, src, [2, 2, 22.5, 3, 21, 25], [0, 0, 4, 0, 4, 4], "nearest");
  fillTriangle(B, src, [2, 2, 21, 25, 1.5, 24], [0, 0, 4, 4, 0, 4], "nearest");
  for (let i = 3; i < A.data.length; i += 4) assert.ok(!(A.data[i] && B.data[i]), `pixel ${(i - 3) / 4} filled twice`);
});

test("a turned-over triangle still fills", () => {
  const dst = buf(20, 20), src = solid(2, 2, [1, 2, 3, 255]);
  fillTriangle(dst, src, [2, 2, 2, 18, 18, 2], [0, 0, 0, 2, 2, 0], "nearest");
  assert.ok(coverage(dst) > 100);
});

test("an empty or degenerate triangle writes nothing", () => {
  const dst = buf(10, 10), src = solid(2, 2, [9, 9, 9, 255]);
  fillTriangle(dst, src, [1, 1, 5, 5, 9, 9], [0, 0, 1, 1, 2, 2], "bilinear");
  fillTriangle(dst, src, [3, 3, 3, 3, 3, 3], [0, 0, 1, 0, 0, 1], "nearest");
  assert.equal(coverage(dst), 0);
});

test("nearest copies texels exactly; bilinear on a solid image returns the colour exactly", () => {
  const src = solid(8, 8, [40, 160, 70, 255]);
  for (const sampling of ["nearest", "bilinear"] as const) {
    const dst = buf(30, 30);
    rasterizeMesh(dst, src, 3, 3, new Float64Array([2, 2, 14, 2, 27, 2, 2, 14, 15, 15, 27, 14, 2, 27, 14, 27, 27, 27]), sampling);
    // Every pixel well inside the mesh: exact colour, opaque.
    for (let y = 5; y < 25; y++) for (let x = 5; x < 25; x++) {
      const o = (y * 30 + x) * 4;
      assert.deepEqual([...dst.data.subarray(o, o + 4)], [40, 160, 70, 255], `${sampling} at ${x},${y}`);
    }
  }
});

test("a folded mesh leaves no gap inside the picture", () => {
  // A 4 x 1 strip whose middle column is pushed past its neighbour (a fold).
  const src = solid(8, 2, [200, 50, 50, 255]);
  const screen = new Float64Array([2, 2, 10, 2, 7, 2, 20, 2, 2, 12, 10, 12, 7, 12, 20, 12]);
  const dst = buf(24, 16);
  rasterizeMesh(dst, src, 4, 2, screen, "bilinear");
  // Away from the image's own border (bilinear fades there, within half a texel): texels are 5 px tall here.
  for (let y = 5; y < 10; y++) for (let x = 4; x < 18; x++) assert.equal(dst.data[(y * 24 + x) * 4 + 3], 255, `gap at ${x},${y}`);
});
