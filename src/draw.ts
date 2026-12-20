/**
 * Drawing the bent mesh (puppet spec 001): the triangles are filled by our
 * own rasteriser (src/raster.ts) into a buffer covering the mesh's bounding
 * box, which is then drawn onto the host's context once, on whole pixels,
 * without smoothing. One counted operation per frame on both paths, no seams,
 * and the same pixels on every machine.
 */
import { createCanvas } from "./canvas.js";
import { prepareSource, rasterizeMesh, type Pixels, type Sampling, type Source } from "./raster.js";

/** The host context calls this module makes (a subset of CanvasRenderingContext2D). */
export interface Ctx2D {
  save(): void;
  restore(): void;
  drawImage(image: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
  imageSmoothingEnabled: boolean;
}

export interface ImageLike {
  width: number;
  height: number;
}

interface Off2D {
  drawImage(image: unknown, dx: number, dy: number): void;
  getImageData(x: number, y: number, w: number, h: number): Pixels;
  createImageData(w: number, h: number): Pixels;
  putImageData(img: Pixels, x: number, y: number): void;
}

const SOURCES = new WeakMap<object, Source>();

/** An image's pixels, read once and prepared for sampling (cached per image; never changes a frame). */
export function sourceOf(image: ImageLike): Source {
  const hit = SOURCES.get(image as object);
  if (hit) return hit;
  const octx = createCanvas(image.width, image.height).getContext("2d") as Off2D;
  octx.drawImage(image, 0, 0);
  const src = prepareSource(octx.getImageData(0, 0, image.width, image.height));
  SOURCES.set(image as object, src);
  return src;
}

/**
 * Draw the bent mesh. `screen` holds each mesh point's destination in frame
 * px, (x, y) pairs row by row. The buffer covers the mesh's bounding box,
 * clamped to the frame, so its cost is bounded by the frame size.
 */
export function drawMesh(
  ctx: Ctx2D,
  frame: { width: number; height: number },
  src: Source,
  cols: number,
  rows: number,
  screen: Float64Array,
  sampling: Sampling,
): void {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < screen.length; k += 2) {
    x0 = Math.min(x0, screen[k]);
    x1 = Math.max(x1, screen[k]);
    y0 = Math.min(y0, screen[k + 1]);
    y1 = Math.max(y1, screen[k + 1]);
  }
  const bx = Math.max(0, Math.floor(x0)), by = Math.max(0, Math.floor(y0));
  const bw = Math.min(frame.width, Math.ceil(x1) + 1) - bx, bh = Math.min(frame.height, Math.ceil(y1) + 1) - by;
  if (!(bw > 0) || !(bh > 0)) return;
  // The mesh in buffer coordinates.
  const local = new Float64Array(screen.length);
  for (let k = 0; k < screen.length; k += 2) {
    local[k] = screen[k] - bx;
    local[k + 1] = screen[k + 1] - by;
  }
  const off = createCanvas(bw, bh);
  const octx = off.getContext("2d") as Off2D;
  const img = octx.createImageData(bw, bh);
  rasterizeMesh(img, src, cols, rows, local, sampling);
  octx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, bw, bh, bx, by, bw, bh);
  ctx.restore();
}
