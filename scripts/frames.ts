/** The test signal: 180 frames at 30 fps, a closed form of the frame index (no randomness). */
import type { SignalFrame } from "animspec";

export const FPS = 30;
export const FRAMES = 180;
const BINS = 8;

export function frameAt(n: number): SignalFrame {
  const t = n / FPS;
  const amplitude = 0.5 + 0.35 * Math.sin(n / 9);
  const values = new Float64Array(BINS);
  const spectrum = new Float64Array(BINS);
  for (let i = 0; i < BINS; i++) {
    values[i] = 0.5 + 0.4 * Math.sin(n / 7 + i);
    spectrum[i] = 0.5 + 0.4 * Math.cos(n / 11 + i * 0.7);
  }
  return { index: n, t, values, spectrum, amplitude, energy: amplitude * 0.8 };
}
