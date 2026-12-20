/**
 * `ext:puppet/mesh` (spec 038): bend one declared image asset with up to eight
 * bones on a grid mesh. Params as contracts/mesh-params.md.
 */
import type { PrimitiveDef, ParamSpec } from "animspec";
import { parseBones, MAX_BONES } from "./bones.js";
import { buildRig, boneTransforms, posePoints } from "./skin.js";
import { applySway } from "./sway.js";
import { drawMesh, sourceOf, type Ctx2D, type ImageLike } from "./draw.js";
import { mappedSource } from "./palette.js";

type Layer = Record<string, unknown>;
const num = (l: Layer, k: string, d: number): number =>
  typeof l[k] === "number" && Number.isFinite(l[k] as number) ? (l[k] as number) : d;
const str = (l: Layer, k: string, d: string): string => (typeof l[k] === "string" ? (l[k] as string) : d);

/** Mesh density bounds and defaults: chosen so the default and the densest mesh stay inside the 50 ms budget on slow CI machines. */
export const MAX_COLS = 24, MAX_ROWS = 33, DEFAULT_COLS = 12, DEFAULT_ROWS = 20;

export const DEFAULT_BONES = "spine 0.5 0.95 0.5 0.45 0.3 -;head 0.5 0.45 0.5 0.05 0.22 spine";

/** Breathing stretch per unit of signal level away from 0.5 (`drive: level`). */
export const DRIVE_STRETCH = 0.06;

const pose: Record<string, ParamSpec> = {};
for (let i = 0; i < MAX_BONES; i++) {
  pose[`r${i}`] = { type: "number", min: -180, max: 180, default: 0, desc: `rotation of bone ${i} (entry ${i + 1} in bones) about its start, degrees, positive clockwise` };
}
for (let i = 0; i < MAX_BONES; i++) {
  pose[`s${i}`] = { type: "number", min: -0.5, max: 1, default: 0, desc: `stretch of bone ${i} along its axis (0 none)` };
}

export const params: Record<string, ParamSpec> = {
  asset: { type: "string", default: "main", maxLen: 16, example: "hero", desc: "the id of an image asset declared in the spec's `assets`" },
  bones: {
    type: "string",
    default: DEFAULT_BONES,
    maxLen: 600,
    example: "spine 0.5 0.62 0.5 0.38 0.18 -;head 0.5 0.38 0.5 0.12 0.14 spine",
    desc: "bones split by ';': 'name x0 y0 x1 y1 radius parent' in image fractions (radius in image heights), parent '-' for none; at most 8",
  },
  ...pose,
  sway: { type: "number", min: 0, max: 4, default: 0, desc: "first sway frequency, Hz (0 off)" },
  sway2: { type: "number", min: 0, max: 4, default: 0, desc: "second sway frequency, Hz (0 off)" },
  swayFrom: { type: "number", min: 0, max: 1, default: 0.6, desc: "image-height fraction where sway starts" },
  swayAmount: { type: "number", min: 0, max: 0.2, default: 0.02, desc: "sway size, image-width fraction" },
  drive: { type: "enum", values: ["level", "none"], default: "level", desc: "level: a small breathing stretch from the signal level; none: only the pose params move it" },
  colour: { type: "enum", values: ["asset", "palette"], default: "asset", desc: "asset: the art's own colours (creative mode only); palette: mapped to palette colours" },
  x: { type: "number", min: -0.5, max: 1.5, default: 0.5, desc: "horizontal centre, frame-width fraction" },
  y: { type: "number", min: -0.5, max: 1.5, default: 0.5, desc: "vertical centre, frame-height fraction" },
  size: { type: "number", min: 0.05, max: 2, default: 0.9, desc: "drawn height, frame-height fraction" },
  cols: { type: "number", min: 2, max: MAX_COLS, default: DEFAULT_COLS, desc: "mesh columns" },
  rows: { type: "number", min: 2, max: MAX_ROWS, default: DEFAULT_ROWS, desc: "mesh rows" },
};

export const mesh: PrimitiveDef = {
  type: "mesh",
  category: "sprite",
  description:
    "bends one declared image asset with up to eight bones on a grid mesh, with optional cloth sway, so painted art can breathe, nod and raise an arm without being cut into parts (plugin tier)",
  tier: "external",
  params,
  draw(ctx, d, f, l, p, x) {
    const image = x.assets?.[str(l, "asset", "main")] as ImageLike | undefined;
    if (!image || !(image.width > 0) || !(image.height > 0)) return;
    // The art's own colours only for colour: asset in creative mode, never in pixel mode (as core `image`).
    const own = str(l, "colour", "asset") === "asset" && x.creative === true && x.pixel !== true;

    const cols = Math.max(2, Math.min(MAX_COLS, Math.round(num(l, "cols", DEFAULT_COLS))));
    const rows = Math.max(2, Math.min(MAX_ROWS, Math.round(num(l, "rows", DEFAULT_ROWS))));
    const bonesSource = str(l, "bones", DEFAULT_BONES);
    const bones = parseBones(bonesSource);
    const aspect = image.width / image.height;
    const rig = buildRig(bonesSource, bones, cols, rows, aspect);

    // drive: level adds a breathing stretch along the first valid bone.
    const breath = str(l, "drive", "level") === "level" ? (f.amplitude - 0.5) * DRIVE_STRETCH : 0;
    const firstSlot = bones.length > 0 ? bones[0].slot : -1;
    const transforms = boneTransforms(
      rig,
      (slot) => num(l, `r${slot}`, 0),
      (slot) => num(l, `s${slot}`, 0) + (slot === firstSlot ? breath : 0),
    );
    const pts = posePoints(rig, transforms);
    // Cloth sway below swayFrom, from each point's rest height (research R6).
    applySway(pts, rig.rest, {
      sway: num(l, "sway", 0),
      sway2: num(l, "sway2", 0),
      swayFrom: num(l, "swayFrom", 0.6),
      swayAmount: num(l, "swayAmount", 0.02),
    }, f.t, aspect);

    // Place: image height = size × frame height, image centre at (x, y).
    const pixel = x.pixel === true;
    const round = (v: number) => (pixel ? Math.round(v) : v);
    const H = round(num(l, "size", 0.9) * d.height);
    if (!(H > 0)) return;
    const cx = round(num(l, "x", 0.5) * d.width), cy = round(num(l, "y", 0.5) * d.height);
    const screen = new Float64Array(pts.length);
    for (let k = 0; k < pts.length; k += 2) {
      screen[k] = (pts[k] - aspect / 2) * H + cx;
      screen[k + 1] = (pts[k + 1] - 0.5) * H + cy;
    }
    const src = sourceOf(image);
    if (own) drawMesh(ctx as unknown as Ctx2D, d, src, cols, rows, screen, "bilinear");
    else drawMesh(ctx as unknown as Ctx2D, d, mappedSource(src, p), cols, rows, screen, "nearest");
  },
};
