/**
 * `npm run verify` (after build and unit tests): the end-to-end checks of
 * spec 038, through the real host, the `animspec render` CLI, with the built
 * plugin loaded by `--plugin`.
 *
 * - SC-002 repeat: two separate renders of the five-bone fixture are
 *   byte-identical, frame by frame (frames 0–120, a superset of 0–59).
 * - SC-003 range: frames 100–120 rendered alone, in a fresh process, equal
 *   the same frames of a render from frame 0.
 * - R-SC2 (puppet spec 001): frames 0, 60 and 120 hash the same as on the
 *   machine that recorded fixtures/expected-hashes.json.
 * - It moves: frames differ over time, so the checks are not passing on an
 *   empty or static picture.
 *
 * - The plugin verifier (animspec/verify): all five checks.
 * - SC-005 budget: the densest mesh (24 × 33) at 1920 × 1080 stays within
 *   3,000 counted operations and 50 ms, on both drawing paths.
 * - SC-001 seams: a fully opaque stand-in for the fixture art, on the spec's
 *   black background, bent by the five-bone rig on a 16 × 28 mesh for 180 frames at 1280 × 720: no
 *   pixel with art on all four sides (within 3 px) differs from the art's colour.
 * - US2 sway: with bones at rest, frames at two times differ only below
 *   swayFrom, and more further down.
 * - FR-014: malformed layers render without throwing.
 *
 * Exit 1 on any failure.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import { registerPlugin, validateAnimSpec, drawSpec } from "animspec";
import { verifyPlugin } from "animspec/verify";
import puppet from "../src/index.ts";
import { mesh, MAX_COLS, MAX_ROWS } from "../src/mesh.ts";
import { createCanvas } from "../src/canvas.ts";
import { frameAt, FRAMES } from "./frames.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const W = 1280, H = 720, FRAME_BYTES = W * H * 4;
const SPEC = "fixtures/five-bones.json", SIGNAL = "fixtures/t.asft", PLUGIN = "./dist/index.js";

interface Render {
  hashes: Map<number, string>;
  layerErrors: string[];
}

/** Render [start, end) with the CLI; hash each raw RGBA frame as it streams in. */
function render(start: number, end: number): Promise<Render> {
  return new Promise((resolve, reject) => {
    const args = ["animspec", "render", SPEC, "--signal", SIGNAL, "--creative", "--plugin", PLUGIN,
      "--width", String(W), "--height", String(H), "--start", String(start), "--end", String(end), "--raw"];
    const child = spawn("npx", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    const hashes = new Map<number, string>();
    const layerErrors: string[] = [];
    let n = start, hash = createHash("sha256"), filled = 0, stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      let off = 0;
      while (off < chunk.length) {
        const take = Math.min(FRAME_BYTES - filled, chunk.length - off);
        hash.update(chunk.subarray(off, off + take));
        filled += take;
        off += take;
        if (filled === FRAME_BYTES) {
          hashes.set(n++, hash.digest("hex"));
          hash = createHash("sha256");
          filled = 0;
        }
      }
    });
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      for (const l of stderr.split("\n")) if (l.includes("layerError")) layerErrors.push(l);
      if (code !== 0) return reject(new Error(`render ${start}-${end} exited ${code}: ${stderr.slice(-800)}`));
      if (filled !== 0 || hashes.size !== end - start) return reject(new Error(`render ${start}-${end}: got ${hashes.size} whole frames`));
      resolve({ hashes, layerErrors });
    });
  });
}

let failed = false;
const check = (ok: boolean, label: string, detail: string) => {
  console.log(`${ok ? "pass" : "FAIL"}  ${label}: ${detail}`);
  if (!ok) failed = true;
};

const [a, b, c] = await Promise.all([render(0, 121), render(0, 121), render(100, 121)]);

check(a.layerErrors.length + b.layerErrors.length + c.layerErrors.length === 0, "no layer errors",
  a.layerErrors.concat(b.layerErrors, c.layerErrors).slice(0, 3).join(" | ") || "none");

const repeatDiffs = [...a.hashes].filter(([n, h]) => b.hashes.get(n) !== h).map(([n]) => n);
check(repeatDiffs.length === 0, "SC-002 repeat render", repeatDiffs.length ? `frames differ: ${repeatDiffs.slice(0, 10).join(", ")}` : `${a.hashes.size} frames byte-identical`);

const rangeDiffs = [...c.hashes].filter(([n, h]) => a.hashes.get(n) !== h).map(([n]) => n);
check(rangeDiffs.length === 0, "SC-003 range render", rangeDiffs.length ? `frames differ: ${rangeDiffs.slice(0, 10).join(", ")}` : `frames 100-120 alone match the full render`);

// R-SC2 (puppet spec 001): the same pixels on every machine. Frames 0, 60 and
// 120 are compared with hashes recorded on one machine (RECORD=1 rewrites them).
const HASHES = new URL("../fixtures/expected-hashes.json", import.meta.url);
const picked = Object.fromEntries([0, 60, 120].map((n) => [String(n), a.hashes.get(n)]));
if (process.env.RECORD === "1") {
  writeFileSync(HASHES, JSON.stringify(picked, null, 2) + "\n");
  console.log("recorded fixtures/expected-hashes.json");
}
const expected = JSON.parse(readFileSync(HASHES, "utf8")) as Record<string, string>;
const hashDiffs = Object.keys(expected).filter((n) => expected[n] !== picked[n]);
check(hashDiffs.length === 0, "R-SC2 same pixels on every machine", hashDiffs.length ? `frames ${hashDiffs.join(", ")} differ from fixtures/expected-hashes.json: ${hashDiffs.map((n) => picked[n]?.slice(0, 12)).join(", ")}` : `frames 0, 60, 120 match the recorded hashes`);

const distinct = new Set(a.hashes.values()).size;
check(distinct > 60, "it moves", `${distinct} distinct frames of ${a.hashes.size}`);

// ---- the plugin verifier ---------------------------------------------------------
const report = verifyPlugin(puppet);
for (const prim of report.primitives) {
  for (const c of prim.checks) check(c.pass, `verifyPlugin ${c.name}`, c.pass ? c.measured || "ok" : `${c.measured} (allowed ${c.allowed}) — ${c.case}`);
}
check(report.ok, "verifyPlugin", report.ok ? "all checks pass" : "failed");

// ---- budget at the densest mesh ------------------------------------------------------
const COUNTED = new Set(["fillRect", "strokeRect", "clearRect", "fill", "stroke", "fillText", "strokeText", "drawImage", "putImageData"]);
type AnyCtx = Record<string, any>;
function counting(ctx: AnyCtx): { ctx: AnyCtx; count: () => number } {
  let n = 0;
  const proxy = new Proxy(ctx, {
    get(target, key) {
      const v = target[key as string];
      if (typeof v !== "function") return v;
      return (...args: unknown[]) => {
        if (COUNTED.has(key as string)) n++;
        return v.apply(target, args);
      };
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  });
  return { ctx: proxy, count: () => n };
}
const BUDGET = { width: 1920, height: 1080 };
const DENSE = { type: "ext:puppet/mesh", asset: "main", cols: MAX_COLS, rows: MAX_ROWS };
const PAL = { bg: "black", fg: "white", accent: "#ff3030" };
const heroImage = await (await import("../src/canvas.ts")).loadImage(readFileSync(new URL("../fixtures/hero.png", import.meta.url)));
for (const creative of [true, false]) {
  const dctx = { reducedFlicker: true, seed: 1, layerSeed: 1, font: "sans-serif", creative, assets: { main: heroImage } };
  const frame = frameAt(47);
  const fresh = () => createCanvas(BUDGET.width, BUDGET.height).getContext("2d") as AnyCtx;
  const counted = counting(fresh());
  mesh.draw(counted.ctx as any, BUDGET, frame, DENSE, PAL, dctx as any);
  const ops = counted.count();
  const times: number[] = [];
  const ctx = fresh();
  mesh.draw(ctx as any, BUDGET, frame, DENSE, PAL, dctx as any); // warm-up
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    mesh.draw(ctx as any, BUDGET, frameAt(47 + i), DENSE, PAL, dctx as any);
    ctx.getImageData(0, 0, 1, 1);
    times.push(performance.now() - t0);
  }
  const ms = times.sort((x, y) => x - y)[2];
  const path = creative ? "creative" : "palette";
  check(ops > 0 && ops <= 3000, `SC-005 operations, ${path} path`, `${ops} at ${MAX_COLS} x ${MAX_ROWS}, 1920 x 1080 (allowed 1-3000)`);
  check(ms <= 50, `SC-005 time, ${path} path`, `${ms.toFixed(1)} ms median of 5 (allowed 50)`);
}

// ---- seams ---------------------------------------------------------------------------------
registerPlugin(puppet);
const fixture = JSON.parse(readFileSync(new URL("../fixtures/five-bones.json", import.meta.url), "utf8"));
const v = validateAnimSpec(fixture);
if (!v.spec || v.spec.layers?.length !== 1) throw new Error(`fixture spec does not validate: ${v.errors.join("; ")}`);
const SEAM = { width: 1280, height: 720 };
const ART = [40, 160, 70];
const solid = createCanvas(heroImage.width, heroImage.height);
const sctx = solid.getContext("2d") as AnyCtx;
sctx.fillStyle = `rgb(${ART.join(",")})`;
sctx.fillRect(0, 0, heroImage.width, heroImage.height);
// SC-001 names a 16 x 28 mesh; the fixture itself uses the default density.
const seamSpec = { ...v.spec, background: "black", layers: v.spec.layers.map((l) => ({ ...l, cols: 16, rows: 28 })) };
const R = 3; // how far to look for art on each side of a non-art pixel
const isArt = (d: Uint8ClampedArray, i: number) => Math.abs(d[i] - ART[0]) <= 2 && Math.abs(d[i + 1] - ART[1]) <= 2 && Math.abs(d[i + 2] - ART[2]) <= 2;
let seamPixels = 0, seamFrames = 0, firstSeam = "", worst = 0;
const canvas = createCanvas(SEAM.width, SEAM.height);
const cctx = canvas.getContext("2d") as AnyCtx;
for (let n = 0; n < FRAMES; n++) {
  cctx.setTransform(1, 0, 0, 1, 0, 0);
  drawSpec(cctx as any, SEAM, frameAt(n), seamSpec as any, { reducedFlicker: true, creative: true, seed: 0, assets: { hero: solid as any } });
  const d = cctx.getImageData(0, 0, SEAM.width, SEAM.height).data;
  // Art mask; any non-art pixel enclosed by art is a seam.
  const W2 = SEAM.width, H2 = SEAM.height;
  const art = new Uint8Array(W2 * H2);
  for (let k = 0; k < W2 * H2; k++) art[k] = isArt(d, k * 4) ? 1 : 0;
  let here = 0;
  for (let y = R; y < H2 - R; y++) {
    for (let x = R; x < W2 - R; x++) {
      if (art[y * W2 + x]) continue;
      // A non-art pixel with art within R on all four sides: a gap inside the picture (not its outline).
      let l = false, r = false, u = false, dn = false;
      for (let q = 1; q <= R; q++) {
        l ||= art[y * W2 + x - q] === 1; r ||= art[y * W2 + x + q] === 1;
        u ||= art[(y - q) * W2 + x] === 1; dn ||= art[(y + q) * W2 + x] === 1;
      }
      if (l && r && u && dn) {
        here++;
        const i = (y * W2 + x) * 4;
        worst = Math.max(worst, Math.abs(d[i] - ART[0]), Math.abs(d[i + 1] - ART[1]), Math.abs(d[i + 2] - ART[2]));
        if (!firstSeam) firstSeam = `frame ${n} at (${x}, ${y})`;
      }
    }
  }
  if (here) seamFrames++;
  seamPixels += here;
}
check(seamPixels === 0, "SC-001 seams", seamPixels ? `${seamPixels} gap pixels in ${seamFrames} frames, first ${firstSeam}, worst off by ${worst} of 255 in a channel` : `none in ${FRAMES} frames at 1280 x 720`);

// ---- sway (US2): with bones at rest, only the region below swayFrom moves, more further down ----
{
  const SW = { width: 640, height: 720 };
  const layer = { type: "ext:puppet/mesh", asset: "main", bones: "", drive: "none", sway: 0.5, sway2: 1.1, swayFrom: 0.5, swayAmount: 0.05, x: 0.5, y: 0.5, size: 0.9 };
  const render = (n: number) => {
    const c = createCanvas(SW.width, SW.height).getContext("2d") as AnyCtx;
    mesh.draw(c as any, SW, frameAt(n), layer, PAL, { reducedFlicker: true, seed: 1, font: "x", creative: true, assets: { main: heroImage } } as any);
    return c.getImageData(0, 0, SW.width, SW.height).data as Uint8ClampedArray;
  };
  const a1 = render(10), a2 = render(40);
  // Rows of the drawn image: top at (1 - size) / 2 of the frame height.
  const top = Math.round(SW.height * 0.05), h = SW.height * 0.9;
  const rowDiff = (y: number) => { let n = 0; for (let x = 0; x < SW.width; x++) { const i = (y * SW.width + x) * 4; if (a1[i] !== a2[i] || a1[i + 1] !== a2[i + 1] || a1[i + 2] !== a2[i + 2] || a1[i + 3] !== a2[i + 3]) n++; } return n; };
  const band = (from: number, to: number) => { let n = 0; for (let y = Math.round(top + from * h); y < Math.round(top + to * h); y++) n += rowDiff(y); return n; };
  // Above swayFrom (with a row of margin for the mesh cell straddling it): no change.
  const above = band(0, 0.5 - 2 / 28), mid = band(0.55, 0.75), low = band(0.8, 1);
  check(above === 0 && low > mid && mid > 0, "US2 sway below swayFrom only",
    `changed pixels: above ${above}, 0.55-0.75 ${mid}, 0.8-1 ${low} (allowed: 0 above, growing downward)`);
}

// ---- malformed input ---------------------------------------------------------------------------
const bad: Array<[string, Record<string, unknown>]> = [
  ["missing asset", { asset: "nope" }],
  ["empty bones", { bones: "" }],
  ["parent listed later", { bones: "kid 0.5 0.5 0.5 0.9 0.1 root;root 0.5 0.1 0.5 0.5 0.1 -" }],
  ["nine bones", { bones: Array.from({ length: 9 }, (_, i) => `b${i} 0.5 0.${i} 0.5 0.${i + 1} 0.1 -`).join(";") }],
  ["garbage bones", { bones: ";;; x y z ;; 1 2 3 4 5 6 7 8" }],
  ["wrong types", { cols: "many", size: null, r0: "90", colour: 7 }],
];
for (const creative of [true, false]) {
  for (const [label, extra] of bad) {
    let error = "";
    try {
      const ctx = createCanvas(320, 180).getContext("2d");
      mesh.draw(ctx as any, { width: 320, height: 180 }, frameAt(3), { type: "ext:puppet/mesh", asset: "main", ...extra }, PAL, { reducedFlicker: true, seed: 1, font: "x", creative, assets: { main: heroImage } } as any);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    check(error === "", `FR-014 ${label} (${creative ? "creative" : "palette"})`, error || "renders without throwing");
  }
}

process.exit(failed ? 1 : 0);
