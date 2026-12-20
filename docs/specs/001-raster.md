# Spec 001: a seam-free software triangle rasteriser

**Status**: draft, for review · **Date**: 2026-12-20 · **Package**: `@animspec/puppet` (internal module first)

**Relates to**: animspec spec 038 (puppet mesh plugin): SC-001 (no visible seams), SC-005 (budget), research R3
(palette path) and R4 (triangle drawing). If this spec is adopted, R3 and R4 are amended in animspec.

## Problem

The mesh is drawn today as one clipped `drawImage` per triangle. Skia anti-aliases each clip on its own, so where two
triangles share an edge, or where a hard bend folds the mesh over itself, a pixel can end up only partly covered by
every triangle that touches it. Against a dark background that shows as a faint line (conflation). Growing each
triangle by 0.75 px and drawing folded cells twice brought the 180-frame seam test from 1.37 million bad pixels to 57
on macOS, but Linux still shows about 2,900, at most 7 of 255 levels off. Canvas 2D offers no way to turn clip
anti-aliasing off, and Skia's own developers say adjacent anti-aliased shapes only meet cleanly with multisampling or
without anti-aliasing (see Sources).

A second cost of the current approach: the same spec renders slightly differently on macOS and Linux, because each
platform's Skia decides edge coverage.

## Goal

Draw the bent mesh by filling pixels ourselves, in plain JavaScript, so that:

1. every pixel inside the bent mesh is covered exactly once per triangle that owns it, so there are no seams, folds
   included;
2. the pixels are byte-identical on every machine (no platform rasteriser decides coverage);
3. a frame still costs one counted drawing operation on the host's canvas, on both drawing paths;
4. it fits the 50 ms budget on a CI runner at the densest mesh (24 × 33) at 1920 × 1080.

## Non-goals (this spec)

- Perspective-correct mapping (the mesh is affine per triangle; it stays affine).
- Anti-aliasing the mesh's outer outline. The outline comes from the art's own alpha; art that is opaque to its very
  edge gets a hard outline (see Risks).
- A public package. The module stays inside the puppet until it has proven itself; extracting it (for example as
  `@animspec/raster`) is a later, separate decision.
- GPU drawing (animspec's constitution, principle III: CPU only).

## Design

**Input**: the source image as RGBA bytes; the mesh (`cols`, `rows`, the bent screen points in px); the frame-space
bounding box to fill; a sampling mode (`bilinear` or `nearest`).

**Source pixels**: the image is drawn once onto an off-screen canvas and read back with `getImageData`, cached per
image object (as the palette path's mapped copy is). Premultiplied alpha is used for sampling, so transparent texels
never bleed dark colour into edges.

**Coverage rule**: each triangle is filled with integer edge functions on a fixed-point grid (8 bits of subpixel
precision), sampling at pixel centres, with the top-left fill rule. A pixel centre on an edge shared by two triangles
belongs to exactly one of them, so a shared edge is neither skipped nor doubled. Turned-over triangles (folds) are
filled too, with their winding normalised. No overlap growth and no second pass are needed, so `grow` and
`foldedCells` go away.

**Sampling**: for each covered pixel, the inverse affine map of its triangle gives the source point. `bilinear`
blends the four nearest texels (creative mode); `nearest` takes one (palette path and pixel mode). The arithmetic is
`+ - * /` and `Math.floor` on IEEE doubles only, which JavaScript defines exactly, so results are identical on every
platform.

**Compositing**: triangles are filled in mesh order; each covered pixel is composited source-over onto the buffer
(premultiplied), so where a fold puts one part of the picture over another, the later part is on top, as today.

**Output**: the buffer is put onto an off-screen canvas the size of the bounding box (clamped to the frame) and drawn
onto the host's context with one `drawImage`, on whole pixels, without smoothing. That is the layer's single counted
operation on both paths.

**Palette path**: the source is mapped to the palette once per palette (cached, as today) with alpha thresholded,
then rasterised with `nearest`. Every pixel written is then an exact palette colour at alpha 0 or 255, so the
per-frame remapping pass goes away.

**Module**: `src/raster.ts`, independent of animspec and of any canvas: it works on `{ data, width, height }` buffers,
so it can be tested on bare arrays and extracted later without changes.

```ts
rasterizeMesh(dst: Buffer, src: Buffer, cols: number, rows: number,
              screen: Float64Array, origin: { x: number; y: number }, sampling: "bilinear" | "nearest"): void
```

## Success criteria

- **R-SC1 (seams)**: the existing SC-001 check (opaque stand-in, five-bone rig on a 16 × 28 mesh, 180 frames at
  1280 × 720) finds 0 gap pixels, with its current tolerance of 2 levels, on macOS and on the Linux CI runner.
- **R-SC2 (same pixels everywhere)**: the hashes of frames 0, 60 and 120 of the five-bone fixture are equal on macOS
  and Linux (CI prints them; the check compares with hashes recorded from the macOS run).
- **R-SC3 (budget)**: on the CI runner, the densest mesh at 1920 × 1080 stays at or under 50 ms on both paths, and
  `verifyPlugin`'s budget check passes; 1 counted operation per frame on both paths.
- **R-SC4 (unchanged guarantees)**: repeat and range renders stay byte-identical, `verifyPlugin` passes all five
  checks, malformed input never throws, and every unit test passes.
- **R-SC5 (looks the same)**: side by side with today's renderer at frames 0, 45 and 90 of the fixture, no visible
  difference other than the missing seams (checked by eye, with the frames attached to the pull request).

## Tasks

1. `src/raster.ts`: fixed-point edge functions, top-left rule, bounding-box iteration per triangle.
2. Unit tests on bare buffers: two triangles sharing an edge cover every pixel of their square exactly once; a
   turned-over triangle fills; an empty or degenerate triangle writes nothing; `nearest` copies texels exactly;
   `bilinear` on a solid image returns that colour exactly.
3. Source-pixel cache (premultiplied) per image; bilinear and nearest sampling.
4. Wire the creative path: raster buffer, then one `drawImage`; remove `grow`, `foldedCells` and the clip drawing.
5. Wire the palette path: mapped source plus `nearest`; drop the per-frame remap.
6. Pixel mode: whole-pixel placement plus `nearest` (as today).
7. Timing: measure locally and on CI at the densest mesh; if over, profile and optimise the inner loop (row spans
   instead of per-pixel edge tests, typed arrays, no allocation per frame).
8. `verify.ts`: add R-SC2 (cross-machine hashes); keep every existing check unchanged.
9. Side-by-side frames for R-SC5; README update.
10. If adopted: animspec pull request amending spec 038 research R3 and R4 (and the plan) to the rasteriser.

## Risks

- **Speed.** JavaScript fills about 0.5 to 1.3 million pixels per frame here; bilinear sampling is the costly part.
  The palette mapping loop already runs 1.26 million pixels in about 3 ms, which suggests it fits, but this is the
  first thing to measure (task 7). Fallback: keep the current renderer and amend SC-001 instead.
- **Hard outlines on art opaque to its edge.** Today Skia smooths the mesh's outer edge; without anti-aliasing, art
  that fills its image to the border gets a stair-stepped outline. Most character art has a transparent margin, so
  its outline comes from its own alpha. If needed, a later spec can add coverage anti-aliasing on boundary edges only
  (outer mesh edges are never shared, so that reintroduces no seams).
- **Bilinear sampling differences.** Skia's bilinear filter and ours may differ slightly, so the picture can shift by
  a level here and there; R-SC5 checks that nothing visible changes.

## Sources

- [Skia discuss: adjacent polygons don't line up well if antialiased](https://groups.google.com/g/skia-discuss/c/NlKpD2X_5uc)
- [Skia discuss: AA creating gaps between fills](https://groups.google.com/g/skia-discuss/c/mU4X9An_844)
- [Stack Overflow (archive): eliminating seams between UV-mapped triangles in HTML5 canvas](https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/questions/7274150/how-to-eliminate-the-seam-between-uv-map-triangles-html5-canvas)
- [Spine forum: canvas triangle rendering artifacts](https://esotericsoftware.com/forum/d/17607)
