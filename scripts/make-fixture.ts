/**
 * `npm run fixture`: (re)make the test fixtures in fixtures/.
 *
 * - hero.png: an original, procedurally painted full-body figure (512 × 1024),
 *   proportioned to the five bones in five-bones.json. Not any existing character.
 * - assets.json: its sha256 and size, as a spec's `assets` entry.
 * - five-bones.json: the five-bone spec from contracts/plugin-module.md.
 * - t.asft: a 180-frame, 30 fps signal track for the CLI (same frames as frameAt()).
 *
 * Deterministic: no clock, no randomness.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { encodeSignalTrack } from "animspec";
import { createCanvas } from "../src/canvas.ts";
import { frameAt, FRAMES, FPS } from "./frames.ts";
import { VERSION } from "../src/version.ts";

const W = 512, H = 1024;
const dir = new URL("../fixtures/", import.meta.url);
mkdirSync(dir, { recursive: true });

// ---- the painted figure ------------------------------------------------------
const canvas = createCanvas(W, H);
const g = canvas.getContext("2d") as CanvasRenderingContext2D;
const X = (u: number) => u * W, Y = (v: number) => v * H;

function blob(cx: number, cy: number, rx: number, ry: number, inner: string, outer: string, rot = 0) {
  const grad = g.createRadialGradient(X(cx) - rx * 0.3, Y(cy) - ry * 0.3, 1, X(cx), Y(cy), Math.max(rx, ry));
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(X(cx), Y(cy), rx, ry, rot, 0, Math.PI * 2);
  g.fill();
}
function limb(x0: number, y0: number, x1: number, y1: number, width: number, light: string, dark: string) {
  const grad = g.createLinearGradient(X(x0) - width, Y(y0), X(x0) + width, Y(y0));
  grad.addColorStop(0, dark);
  grad.addColorStop(0.45, light);
  grad.addColorStop(1, dark);
  g.strokeStyle = grad;
  g.lineWidth = width;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(X(x0), Y(y0));
  g.lineTo(X(x1), Y(y1));
  g.stroke();
}

// Cloak, from the shoulders to the hem: the region that sways.
const cloak = g.createLinearGradient(0, Y(0.34), 0, Y(0.98));
cloak.addColorStop(0, "#2f4a7a");
cloak.addColorStop(1, "#18243f");
g.fillStyle = cloak;
g.beginPath();
g.moveTo(X(0.36), Y(0.36));
g.quadraticCurveTo(X(0.22), Y(0.7), X(0.18), Y(0.97));
g.lineTo(X(0.82), Y(0.97));
g.quadraticCurveTo(X(0.78), Y(0.7), X(0.64), Y(0.36));
g.closePath();
g.fill();
// Painted folds.
for (let i = 0; i < 7; i++) {
  const u = 0.27 + i * 0.075;
  g.strokeStyle = i % 2 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.18)";
  g.lineWidth = 10 + (i % 3) * 4;
  g.beginPath();
  g.moveTo(X(0.5 + (u - 0.5) * 0.35), Y(0.45));
  g.quadraticCurveTo(X(u + 0.02), Y(0.72), X(u), Y(0.96));
  g.stroke();
}
// Torso and belt.
blob(0.5, 0.5, 70, 135, "#c9824a", "#7a3f1e");
g.fillStyle = "#3b2414";
g.fillRect(X(0.38), Y(0.6), X(0.24), 18);
// Left arm hanging, right arm raised forward along the arm and fore bones.
limb(0.38, 0.37, 0.3, 0.62, 34, "#d7a37a", "#8c5a3a");
limb(0.62, 0.36, 0.74, 0.5, 34, "#d7a37a", "#8c5a3a");
limb(0.74, 0.5, 0.8, 0.64, 30, "#e2b38c", "#8c5a3a");
blob(0.8, 0.655, 22, 24, "#f0c9a6", "#9a6444");
blob(0.3, 0.635, 22, 24, "#f0c9a6", "#9a6444");
// Neck and head.
limb(0.5, 0.38, 0.5, 0.29, 44, "#e7b994", "#9a6444");
blob(0.5, 0.2, 78, 96, "#f4d2b0", "#b07850");
// Hair, painted in strands.
for (let i = 0; i < 26; i++) {
  const a = Math.PI * (1.05 + (i / 25) * 0.9);
  g.strokeStyle = i % 3 ? "#3a2212" : "#5a3a22";
  g.lineWidth = 9;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(X(0.5) + Math.cos(a) * 60, Y(0.2) + Math.sin(a) * 82);
  g.quadraticCurveTo(X(0.5) + Math.cos(a) * 96, Y(0.2) + Math.sin(a) * 70, X(0.5) + Math.cos(a) * 86, Y(0.24) + 40 + (i % 4) * 8);
  g.stroke();
}
// Eyes and mouth.
g.fillStyle = "#24160c";
g.beginPath(); g.ellipse(X(0.44), Y(0.205), 9, 12, 0, 0, Math.PI * 2); g.fill();
g.beginPath(); g.ellipse(X(0.56), Y(0.205), 9, 12, 0, 0, Math.PI * 2); g.fill();
g.strokeStyle = "#7a3424"; g.lineWidth = 5;
g.beginPath(); g.arc(X(0.5), Y(0.245), 18, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
// Boots below the cloak.
blob(0.42, 0.975, 34, 16, "#4a3020", "#1e120a");
blob(0.58, 0.975, 34, 16, "#4a3020", "#1e120a");

const png = (canvas as unknown as { toBuffer(kind: "image/png"): Buffer }).toBuffer("image/png");
writeFileSync(new URL("hero.png", dir), png);
const sha256 = createHash("sha256").update(png).digest("hex");
writeFileSync(new URL("assets.json", dir), JSON.stringify({ hero: { sha256, width: W, height: H } }, null, 2) + "\n");

// ---- the five-bone spec ---------------------------------------------------------
const spec = {
  background: "black",
  assets: { hero: { sha256, width: W, height: H } },
  plugins: { puppet: { version: VERSION } },
  layers: [
    {
      type: "ext:puppet/mesh",
      asset: "hero",
      x: 0.5,
      y: 0.53,
      size: 0.92,
      bones:
        "spine 0.5 0.62 0.5 0.38 0.18 -;neck 0.5 0.38 0.5 0.3 0.08 spine;head 0.5 0.3 0.5 0.12 0.14 neck;arm 0.62 0.36 0.74 0.5 0.045 spine;fore 0.74 0.5 0.8 0.64 0.04 arm",
      sway: 0.4,
      sway2: 0.9,
      swayFrom: 0.62,
      bind: {
        // Negative is counter-clockwise: the arm on the image's right rises outward.
        r3: { from: "osc", wave: "sine", period: 3, out: [-55, 5] },
        r2: { from: "osc", wave: "sine", period: 5, out: [-6, 6] },
      },
    },
  ],
};
writeFileSync(new URL("five-bones.json", dir), JSON.stringify(spec, null, 2) + "\n");

// ---- the signal track -------------------------------------------------------------
const track = encodeSignalTrack({ fps: FPS, frames: Array.from({ length: FRAMES }, (_, n) => frameAt(n)) });
writeFileSync(new URL("t.asft", dir), track.data);

console.log(`fixtures: hero.png ${W}x${H} sha256 ${sha256.slice(0, 12)}…, five-bones.json, t.asft (${FRAMES} frames)`);
