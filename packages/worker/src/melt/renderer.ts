import { compileInBackground as compileGlInBackground } from "#/gl/program.ts";
import type { GpuTask } from "#/gl/shared.ts";

import { FIELD_REACH } from "./layout.ts";
import { type PackedFrame, ROW } from "./pack.ts";

/** Draws a frame into the lower left corner of the canvas of its context, which has to be at
    least as large as the frame. */
export interface MeltRenderer {
  draw(frame: PackedFrame): void;
  dispose(): void;
}

/** Starts to compile and link a program. Every shader gets FIELD_REACH and the ROW_ numbers of the
    shape texture as defines, and the extra ones given. */
export function compileInBackground(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  defines: Record<string, number> = {},
): GpuTask<WebGLProgram> {
  const rows = Object.fromEntries(Object.entries(ROW).map(([name, row]) => [`ROW_${name}`, row]));
  return compileGlInBackground(gl, "melt", vertex, fragment, { FIELD_REACH, ...rows, ...defines });
}
