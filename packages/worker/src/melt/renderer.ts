import type { PackedFrame } from "./pack.ts";

/** Draws a frame into the lower left corner of the canvas of its context, which has to be at
    least as large as the frame. */
export interface MeltRenderer {
  draw(frame: PackedFrame): void;
  dispose(): void;
}
