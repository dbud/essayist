import { compileProgram as compileGlProgram } from "#/gl/program.ts";

import { FIELD_REACH } from "./layout.ts";
import { type PackedFrame, ROW } from "./pack.ts";

/** Draws a frame into the lower left corner of the canvas of its context, which has to be at
    least as large as the frame. */
export interface MeltRenderer {
  draw(frame: PackedFrame): void;
  dispose(): void;
}

/** Compiles and links a program. Every shader gets FIELD_REACH and the ROW_ numbers of the shape
    texture as defines, and the extra ones given. */
export function compileProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  defines: Record<string, number> = {},
): WebGLProgram | null {
  const rows = Object.fromEntries(Object.entries(ROW).map(([name, row]) => [`ROW_${name}`, row]));
  return compileGlProgram(gl, "melt", vertex, fragment, { FIELD_REACH, ...rows, ...defines });
}
