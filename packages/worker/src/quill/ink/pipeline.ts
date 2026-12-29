import { enableFloatTargets } from "#/gl/float-targets.ts";
import { compilePrograms } from "#/gl/program.ts";
import { sharedPipeline } from "#/gl/shared.ts";

import BLUR from "./blur.frag?raw";
import QUAD from "./quad.vert?raw";
import RESOLVE from "./resolve.frag?raw";
import { targetsWork } from "./sheet.ts";
import STAMP_FRAGMENT from "./stamp.frag?raw";
import STAMP_VERTEX from "./stamp.vert?raw";

const source = (body: string) => `#version 300 es\nprecision highp float;\n${body}`;
// Blur samples on each side of a pixel, covering two sigma.
const TAPS = 8;
/** Floats per nib in the instance buffer: centre (2), half axes (2), angle and soak. */
export const NIB_FLOATS = 6;

const PROGRAM_SOURCES = {
  stamp: { vertex: source(STAMP_VERTEX), fragment: source(STAMP_FRAGMENT) },
  blur: { vertex: source(QUAD), fragment: source(BLUR), defines: { TAPS } },
  resolve: { vertex: source(QUAD), fragment: source(RESOLVE) },
};

/** The programs of the ink in the shared context, and the instance buffer for nibs. */
export interface InkPipeline {
  readonly stamp: WebGLProgram;
  readonly blur: WebGLProgram;
  readonly resolve: WebGLProgram;
  readonly nibs: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
}

/**
 * Returns null if the ink can't run: without float targets, or when a target format is rejected.
 */
async function loadInkPipeline(
  gl: WebGL2RenderingContext,
  abortSignal: AbortSignal,
): Promise<InkPipeline | null> {
  if (!enableFloatTargets(gl) || !targetsWork(gl)) return null;
  const programs = await compilePrograms(gl, PROGRAM_SOURCES, abortSignal);
  return { ...programs, ...createNibBuffer(gl) };
}

function createNibBuffer(gl: WebGL2RenderingContext): Pick<InkPipeline, "nibs" | "buffer"> {
  const nibs = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(nibs);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // Attribute locations in stamp.vert, with their size and offset in floats.
  for (const [location, size, offset] of [
    [0, 2, 0],
    [1, 2, 2],
    [2, 1, 4],
    [3, 1, 5],
  ]) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, NIB_FLOATS * 4, offset * 4);
    gl.vertexAttribDivisor(location, 1);
  }
  gl.bindVertexArray(null);
  return { nibs, buffer };
}

export const inkPipeline = sharedPipeline<InkPipeline>({
  name: "ink",
  load: loadInkPipeline,
  dispose({ stamp, blur, resolve, nibs, buffer }, gl) {
    for (const program of [stamp, blur, resolve]) gl.deleteProgram(program);
    gl.deleteVertexArray(nibs);
    gl.deleteBuffer(buffer);
  },
});
