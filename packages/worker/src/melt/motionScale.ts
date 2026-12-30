import type { Box } from "./layout.ts";

type Size = Pick<Box, "width" | "height">;

/** The fraction of the device resolution to draw at while a large frame changes size. */
export const MOTION_SCALE = 0.5;
// Below this many device pixels, a frame is cheap enough to draw at full resolution.
const LARGE_AREA = 500_000;
// A menu that slows down before it springs back keeps its size for a few frames. The scale stays
// low through such a pause, as switching back and forth would flicker.
const PAUSE_MS = 150;

/** Whether this device needs a lower resolution in motion: phones and tablets have many pixels for
    their graphics chips. The edges of a menu are a little softer while it moves. */
export function savesPixels(): boolean {
  return devicePixelRatio >= 2 && matchMedia("(pointer: coarse)").matches;
}

/** Picks the fraction of the device resolution to draw each frame at. Only a change of size lowers
    it, as when a menu opens, so a hover inside an open menu stays sharp. */
export function createMotionScale() {
  let last: Size | null = null;
  let resizedAt = -Infinity;

  /** Takes the frame in CSS pixels, whether anything in it moves, and the time in milliseconds. */
  return (frame: Size, pixelRatio: number, moving: boolean, now: number): number => {
    const resized = last !== null && (last.width !== frame.width || last.height !== frame.height);
    last = { width: frame.width, height: frame.height };
    if (!moving) {
      resizedAt = -Infinity;
      return 1;
    }
    const large = frame.width * frame.height * pixelRatio ** 2 > LARGE_AREA;
    const lowered = now - resizedAt < PAUSE_MS;
    // A menu that closes gets small, but stays at the low scale until it stops.
    if (resized && (large || lowered)) resizedAt = now;
    return now - resizedAt < PAUSE_MS ? MOTION_SCALE : 1;
  };
}
