import type { Box } from "./layout.ts";

type Size = Pick<Box, "width" | "height">;

/** Fraction of the device resolution for large frames during a change of size. Softens the edges
    slightly. */
export const MOVING_RESOLUTION = 0.5;
// In device pixels. Smaller frames are cheap at full resolution.
const LARGE_AREA = 500_000;
// Covers the short pause of a menu before it springs back, to avoid flicker.
const PAUSE_MS = 150;

export function isHighDpiTouchDevice(): boolean {
  return devicePixelRatio >= 2 && matchMedia("(pointer: coarse)").matches;
}

/** Picks the resolution of each frame, as a fraction of the device resolution. Only a change of
    size lowers it, so hovers inside an open menu stay sharp. */
export function createResolutionScale() {
  let last: Size | null = null;
  let resizedAt = -Infinity;

  /** Takes the frame in CSS pixels and the time in milliseconds. */
  return (frame: Size, pixelRatio: number, moving: boolean, now: number): number => {
    const resized = last !== null && (last.width !== frame.width || last.height !== frame.height);
    last = { width: frame.width, height: frame.height };
    if (!moving) {
      resizedAt = -Infinity;
      return 1;
    }
    const large = frame.width * frame.height * pixelRatio ** 2 > LARGE_AREA;
    const lowered = now - resizedAt < PAUSE_MS;
    // A closing menu stays at the low resolution until it stops, even once small.
    if (resized && (large || lowered)) resizedAt = now;
    return now - resizedAt < PAUSE_MS ? MOVING_RESOLUTION : 1;
  };
}
