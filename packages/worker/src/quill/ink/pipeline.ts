import { enableFloatTargets } from "#/gl/float-targets.ts";
import { compileBlocking } from "#/gl/program.ts";
import { type GpuTask, sharedPipeline } from "#/gl/shared.ts";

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

/** The ink resources in the shared context: the programs, and the instance buffer for nibs. */
export interface Programs {
  readonly stamp: WebGLProgram;
  readonly blur: WebGLProgram;
  readonly resolve: WebGLProgram;
  readonly nibs: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
}

/**
 * Creates the programs. Returns null if the ink can't run: without float targets, or when a target
 * format or a shader is rejected.
 */
function setUp(gl: WebGL2RenderingContext): Programs | null {
  if (!enableFloatTargets(gl) || !targetsWork(gl)) return null;
  const stamp = compileBlocking(gl, "ink", source(STAMP_VERTEX), source(STAMP_FRAGMENT));
  const blur = compileBlocking(gl, "ink", source(QUAD), source(BLUR), { TAPS });
  const resolve = compileBlocking(gl, "ink", source(QUAD), source(RESOLVE));
  if (stamp === null || blur === null || resolve === null) return null;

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
  return { stamp, blur, resolve, nibs, buffer };
}

/** Blocks the page until the programs are ready, so a writing is in ink from the first stroke. */
const setUpBlocking = (gl: WebGL2RenderingContext): GpuTask<Programs> => ({
  isReady: () => true,
  finish: () => setUp(gl),
  cancel() {},
});

export const inkPipeline = sharedPipeline(setUpBlocking, (gl, programs) => {
  for (const program of [programs.stamp, programs.blur, programs.resolve]) {
    gl.deleteProgram(program);
  }
  gl.deleteVertexArray(programs.nibs);
  gl.deleteBuffer(programs.buffer);
});
