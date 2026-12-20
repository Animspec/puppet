/**
 * The off-screen canvas, from the exact `@napi-rs/canvas` build that the
 * installed `animspec` draws with (research R2). Resolving it through
 * `animspec` keeps one copy of the rasteriser in the process, so an off-screen
 * canvas can be drawn onto the host's context.
 */
import { createRequire } from "node:module";

/** The parts of `@napi-rs/canvas` this package uses. */
export interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: "2d"): unknown;
}
interface NapiCanvas {
  createCanvas(width: number, height: number): CanvasLike;
  loadImage(source: Uint8Array): Promise<{ width: number; height: number }>;
}

function resolveNapi(): NapiCanvas {
  // animspec is import-only (no "require" export), so resolve it the ESM way.
  let animspecEntry: string;
  try {
    animspecEntry = import.meta.resolve("animspec");
  } catch {
    throw new Error("@animspec/puppet: the animspec package (>=1.0.0 <2) must be installed");
  }
  return createRequire(animspecEntry)("@napi-rs/canvas") as NapiCanvas;
}

const napi = resolveNapi();

/** A software-rasterised canvas, the same build animspec uses. */
export const createCanvas = (width: number, height: number): CanvasLike => napi.createCanvas(width, height);

/** Decode an image (for scripts and tests; never called while drawing). */
export const loadImage = (bytes: Uint8Array) => napi.loadImage(bytes);
