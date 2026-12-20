/**
 * The palette path (spec 038, research R3). Outside creative mode, or for
 * `colour: palette`, or in pixel mode, the bent mesh is drawn off-screen
 * (nearest sampling), every pixel is mapped to the nearest palette colour
 * (bg, fg, accent, then the roles by name, the order that breaks ties, as core
 * `image`), alpha is thresholded at one half, and the result is drawn onto the
 * frame once, on whole pixels, without smoothing. So every pixel the layer
 * leaves is an exact palette colour: overlapping triangles can never blend two
 * palette colours.
 */
import { createCanvas } from "./canvas.js";
import { drawMesh, type Ctx2D, type ImageLike } from "./draw.js";

export interface PaletteLike {
  bg: string;
  fg: string;
  accent: string;
  roles?: Readonly<Record<string, string>>;
}

interface Off2D extends Ctx2D {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
  putImageData(img: { data: Uint8ClampedArray }, x: number, y: number): void;
}

/**
 * A palette colour as RGB. animspec palettes hold only `black`, `white` or a
 * 3- or 6-digit hex (the spec validator enforces it), parsed exactly as core's
 * `rgbOfColour`. Anything else reads as black.
 */
export function rgbOf(c: string): [number, number, number] {
  if (c === "black") return [0, 0, 0];
  if (c === "white") return [255, 255, 255];
  const h = c.startsWith("#") ? c.slice(1) : c;
  const full = h.length === 3 ? h.split("").map((x) => x + x).join("") : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0, 0, 0];
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The palette colours, deduplicated, in tie-breaking order. */
export function paletteCandidates(p: PaletteLike): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const seen = new Set<string>();
  const roles = p.roles ?? {};
  for (const c of [p.bg, p.fg, p.accent, ...Object.keys(roles).sort().map((k) => roles[k])]) {
    const rgb = rgbOf(c), key = rgb.join(",");
    if (!seen.has(key)) {
      seen.add(key);
      out.push(rgb);
    }
  }
  return out;
}

/** Byte order of a Uint32 view over RGBA bytes on this machine. */
const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const pack = (r: number, g: number, b: number, a: number): number =>
  (LITTLE ? ((a << 24) | (b << 16) | (g << 8) | r) : ((r << 24) | (g << 16) | (b << 8) | a)) >>> 0;

/**
 * Map RGBA pixels in place: nearest candidate colour, alpha to 0 or 255.
 * Reads each pixel as one word; pixels already an exact candidate at full
 * alpha are left as they are, and a run of one colour is looked up once.
 */
export function mapToPalette(px: Uint8ClampedArray, candidates: Array<[number, number, number]>): void {
  const words = new Uint32Array(px.buffer, px.byteOffset, px.byteLength >>> 2);
  const exact = candidates.map(([r, g, b]) => pack(r, g, b, 255));
  const memo = new Map<number, number>();
  let lastIn = -1, lastOut = 0;
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (w === lastIn) {
      words[k] = lastOut;
      continue;
    }
    let out: number | undefined;
    const i = k << 2, a = px[i + 3];
    if (a < 128) out = 0;
    else if (a === 255 && exact.includes(w)) out = w;
    else {
      const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
      out = memo.get(key);
      if (out === undefined) {
        let best = 0, bestD = Infinity;
        for (let c = 0; c < candidates.length; c++) {
          const q = candidates[c], dr = px[i] - q[0], dg = px[i + 1] - q[1], db = px[i + 2] - q[2];
          const dist = dr * dr + dg * dg + db * db;
          if (dist < bestD) {
            bestD = dist;
            best = c;
          }
        }
        out = exact[best];
        memo.set(key, out);
      }
    }
    lastIn = w;
    lastOut = out;
    words[k] = out;
  }
}

/** Mapped copies of each source image, per palette (as core's paletteMapped cache; it never changes a frame). */
const MAPPED = new WeakMap<object, Map<string, ImageLike>>();
const MAPPED_PER_IMAGE = 8;

/** The source image with every pixel mapped to the palette and alpha thresholded (cached). */
function mappedSource(image: ImageLike, candidates: Array<[number, number, number]>): ImageLike {
  const key = candidates.map((c) => c.join(",")).join("|");
  let byKey = MAPPED.get(image as object);
  if (!byKey) {
    byKey = new Map();
    MAPPED.set(image as object, byKey);
  }
  const hit = byKey.get(key);
  if (hit) return hit;
  const off = createCanvas(image.width, image.height);
  const octx = off.getContext("2d") as Off2D;
  octx.drawImage(image, 0, 0, image.width, image.height, 0, 0, image.width, image.height);
  const img = octx.getImageData(0, 0, image.width, image.height);
  mapToPalette(img.data, candidates);
  octx.putImageData(img, 0, 0);
  if (byKey.size >= MAPPED_PER_IMAGE) byKey.delete(byKey.keys().next().value as string);
  byKey.set(key, off);
  return off;
}

/**
 * Draw the bent mesh in palette colours. The off-screen canvas covers the
 * mesh's bounding box, clamped to the frame, so its cost is bounded by the
 * frame size. One counted draw on the frame.
 */
export function drawMeshPalette(
  ctx: Ctx2D,
  frame: { width: number; height: number },
  image: ImageLike,
  cols: number,
  rows: number,
  screen: Float64Array,
  p: PaletteLike,
): void {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < screen.length; k += 2) {
    x0 = Math.min(x0, screen[k]);
    x1 = Math.max(x1, screen[k]);
    y0 = Math.min(y0, screen[k + 1]);
    y1 = Math.max(y1, screen[k + 1]);
  }
  // Padding covers the triangles' overlap.
  const bx = Math.max(0, Math.floor(x0) - 2), by = Math.max(0, Math.floor(y0) - 2);
  const bw = Math.min(frame.width, Math.ceil(x1) + 2) - bx, bh = Math.min(frame.height, Math.ceil(y1) + 2) - by;
  if (!(bw > 0) || !(bh > 0)) return;
  const off = createCanvas(bw, bh);
  const octx = off.getContext("2d") as Off2D;
  octx.setTransform(1, 0, 0, 1, -bx, -by);
  // Warp the already-mapped source with nearest sampling; then only the
  // anti-aliased edges and overlaps still need mapping.
  const candidates = paletteCandidates(p);
  drawMesh(octx, mappedSource(image, candidates), cols, rows, screen, false);
  const img = octx.getImageData(0, 0, bw, bh);
  mapToPalette(img.data, candidates);
  octx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, bw, bh, bx, by, bw, bh);
  ctx.restore();
}
