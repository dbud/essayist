// The render passes of an ink frame: drawing new nibs, blurring all of them, and thresholding. Each
// pass sets all the GL state it uses, because other pipelines share the context.

import type { Stamps } from "#/quill/stamps.ts";

import type { InkFrame, InkLook } from "./ink.ts";
import { NIB_FLOATS } from "./pipeline.ts";
import { blurSize, type Sheet } from "./sheet.ts";

// The soak in milliseconds that maps to 1 - 1/e in the red channel of the nib texture.
const SOAK_SCALE = 20;

/** Draws nibs `first` to `end` into the sheet, keeping the maximum soak and coverage per pixel. */
export function layNibs(
  gl: WebGL2RenderingContext,
  sheet: Sheet,
  frame: InkFrame,
  all: Stamps,
  first: number,
  end: number,
) {
  if (end <= first) return;
  const data = new Float32Array((end - first) * NIB_FLOATS);
  for (let i = first; i < end; i++) {
    const at = (i - first) * NIB_FLOATS;
    data[at] = all.x[i];
    data[at + 1] = all.y[i];
    data[at + 2] = all.a[i];
    data[at + 3] = all.b[i];
    data[at + 4] = all.angle[i];
    data[at + 5] = 1 - Math.exp(-all.soak[i] / SOAK_SCALE);
  }
  const { programs } = sheet;
  gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.laid.framebuffer);
  gl.viewport(0, 0, sheet.width, sheet.height);
  gl.disable(gl.SCISSOR_TEST);
  gl.useProgram(programs.stamp);
  const at = (name: string) => gl.getUniformLocation(programs.stamp, name);
  gl.uniform2f(at("u_origin"), frame.left, frame.top);
  gl.uniform1f(at("u_scale"), frame.scale);
  gl.uniform2f(at("u_size"), sheet.width, sheet.height);
  gl.bindVertexArray(programs.nibs);
  gl.bindBuffer(gl.ARRAY_BUFFER, programs.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, end - first);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
}

export function clearNibs(gl: WebGL2RenderingContext, sheet: Sheet) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.laid.framebuffer);
  gl.disable(gl.SCISSOR_TEST);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

/**
 * Blurs the nib coverage into the field, horizontally and then vertically. `sigma` is in pixels.
 */
export function blurField(gl: WebGL2RenderingContext, sheet: Sheet, sigma: number, swell: number) {
  const { programs } = sheet;
  gl.disable(gl.SCISSOR_TEST);
  gl.disable(gl.BLEND);
  gl.useProgram(programs.blur);
  const at = (name: string) => gl.getUniformLocation(programs.blur, name);
  gl.uniform1i(at("u_source"), 0);
  gl.uniform1i(at("u_letters"), 1);
  gl.uniform1f(at("u_swell"), swell);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, sheet.letters);
  gl.viewport(0, 0, ...blurSize(sheet.width, sheet.height, sheet.shrink));
  for (const [from, into, step, first] of [
    [sheet.laid, sheet.across, [sigma / sheet.width, 0], true],
    [sheet.across, sheet.field, [0, sigma / sheet.height], false],
  ] as const) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from.textures[0]);
    gl.uniform2f(at("u_step"), step[0], step[1]);
    gl.uniform1i(at("u_first"), first ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // Unbind the textures, as the next frame renders into them.
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE0);
}

/**
 * Thresholds the field into the ink outline, rendering into the bottom-left corner of the canvas.
 */
export function cutOutline(
  gl: WebGL2RenderingContext,
  sheet: Sheet,
  frame: InkFrame,
  look: InkLook,
  colour: readonly [number, number, number],
) {
  const { programs } = sheet;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, sheet.width, sheet.height);
  gl.disable(gl.SCISSOR_TEST);
  gl.disable(gl.BLEND);
  gl.useProgram(programs.resolve);
  const at = (name: string) => gl.getUniformLocation(programs.resolve, name);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, sheet.field.textures[0]);
  gl.uniform1i(at("u_field"), 0);
  gl.uniform2f(at("u_size"), sheet.width, sheet.height);
  gl.uniform2f(at("u_origin"), frame.left, frame.top);
  gl.uniform1f(at("u_scale"), frame.scale);
  gl.uniform3f(at("u_colour"), ...colour);
  gl.uniform1f(at("u_wobble"), look.wobble);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindTexture(gl.TEXTURE_2D, null);
}
