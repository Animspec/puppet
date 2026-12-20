/**
 * `npm run verify` (after build and unit tests): the end-to-end checks of
 * spec 038, through the real host, the `animspec render` CLI, with the built
 * plugin loaded by `--plugin`.
 *
 * - SC-002 repeat: two separate renders of the five-bone fixture are
 *   byte-identical, frame by frame (frames 0–120, a superset of 0–59).
 * - SC-003 range: frames 100–120 rendered alone, in a fresh process, equal
 *   the same frames of a render from frame 0.
 * - It moves: frames differ over time, so the checks are not passing on an
 *   empty or static picture.
 *
 * Exit 1 on any failure.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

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

const distinct = new Set(a.hashes.values()).size;
check(distinct > 60, "it moves", `${distinct} distinct frames of ${a.hashes.size}`);

process.exit(failed ? 1 : 0);
