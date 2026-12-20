/**
 * The palette path (spec 038, research R3; puppet spec 001). Outside creative
 * mode, for `colour: palette`, and in pixel mode, the source image is mapped
 * to the palette once per palette (bg, fg, accent, then the roles by name, the
 * order that breaks ties, as core `image`), with alpha thresholded at one
 * half, and the mesh is rasterised from it with nearest sampling. Every pixel
 * the layer leaves is then an exact palette colour at alpha 0 or 255.
 */
import { prepareSource, type Source } from "./raster.js";

export interface PaletteLike {
  bg: string;
  fg: string;
  accent: string;
  roles?: Readonly<Record<string, string>>;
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

/** Mapped copies of each source, per palette (as core's paletteMapped cache; it never changes a frame). */
const MAPPED = new WeakMap<Source, Map<string, Source>>();
const MAPPED_PER_SOURCE = 8;

/** The source with every pixel mapped to the palette and alpha thresholded (cached). */
export function mappedSource(src: Source, p: PaletteLike): Source {
  const candidates = paletteCandidates(p);
  const key = candidates.map((c) => c.join(",")).join("|");
  let byKey = MAPPED.get(src);
  if (!byKey) {
    byKey = new Map();
    MAPPED.set(src, byKey);
  }
  const hit = byKey.get(key);
  if (hit) return hit;
  const data = new Uint8ClampedArray(src.straight);
  mapToPalette(data, candidates);
  const mapped = prepareSource({ data, width: src.width, height: src.height });
  if (byKey.size >= MAPPED_PER_SOURCE) byKey.delete(byKey.keys().next().value as string);
  byKey.set(key, mapped);
  return mapped;
}
