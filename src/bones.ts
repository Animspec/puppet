/**
 * The `bones` param (spec 038, data-model.md "Bone"): entries split by `;`,
 * each `name x0 y0 x1 y1 radius parent`, in image fractions (radius as a
 * fraction of the image height). Parsing never throws: an invalid entry is
 * skipped, and so is every bone whose parent was skipped.
 */

export interface Bone {
  name: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  radius: number;
  /** Index into the returned array, or -1 for a root bone. */
  parent: number;
  /** Position of the entry in the list (0–7), which picks its `r<slot>` and `s<slot>` params. */
  slot: number;
}

/** Bone slots with pose params (`r0`..`r7`, `s0`..`s7`). */
export const MAX_BONES = 8;

const NAME = /^[a-z0-9-]{1,16}$/;
/** Coordinates may lie a little outside the image, for limbs that reach past it. */
const COORD_MIN = -1, COORD_MAX = 2;

export function parseBones(source: string): Bone[] {
  const bones: Bone[] = [];
  const index = new Map<string, number>();
  let slot = -1;
  for (const raw of source.split(";")) {
    const entry = raw.trim();
    if (entry === "") continue;
    slot++;
    // Entries after the eighth are ignored: there are no pose params for them.
    if (slot >= MAX_BONES) break;
    const fields = entry.split(/\s+/);
    if (fields.length !== 7) continue;
    const [name, sx0, sy0, sx1, sy1, sr, parentName] = fields;
    if (!NAME.test(name) || index.has(name)) continue;
    const [x0, y0, x1, y1, radius] = [sx0, sy0, sx1, sy1, sr].map(Number);
    const coordsOk = [x0, y0, x1, y1].every((v) => Number.isFinite(v) && v >= COORD_MIN && v <= COORD_MAX);
    if (!coordsOk || !Number.isFinite(radius) || radius <= 0 || radius > COORD_MAX) continue;
    let parent = -1;
    if (parentName !== "-") {
      const p = index.get(parentName);
      // Unknown, later or skipped parent: skip this bone too.
      if (p === undefined) continue;
      parent = p;
    }
    index.set(name, bones.length);
    bones.push({ name, x0, y0, x1, y1, radius, parent, slot });
  }
  return bones;
}
