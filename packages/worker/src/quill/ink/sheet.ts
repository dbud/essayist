import { createTarget, deleteTarget, type Format, type Target } from "#/gl/targets.ts";

import type { InkFrame } from "./ink.ts";
import type { Programs } from "./pipeline.ts";

/**
 * The resources of a Quill in the shared context: drawn nibs, the letter mask and the blur targets.
 */
export interface Sheet {
  /**
   * The programs of the context the sheet was created in. If they differ from the current ones, the
   * context was restored and the resources of the sheet are gone.
   */
  readonly programs: Programs;
  readonly width: number;
  readonly height: number;
  /** Pixels per texel of the blur targets. */
  readonly shrink: number;
  /** Drawn nibs: soak in red, coverage in alpha. */
  readonly laid: Target;
  readonly letters: WebGLTexture;
  /** The horizontal blur pass writes into `across`, the vertical one into `field`. */
  readonly across: Target;
  readonly field: Target;
}

// Nibs fit in 8 bits; the field can exceed 1 after weighting by soak, so it needs floats.
const laidFormat = (gl: WebGL2RenderingContext): Format => ({
  internal: gl.RGBA8,
  type: gl.UNSIGNED_BYTE,
  filter: gl.LINEAR,
});
const fieldFormat = (gl: WebGL2RenderingContext): Format => ({
  internal: gl.RGBA16F,
  type: gl.HALF_FLOAT,
  filter: gl.LINEAR,
});

/**
 * Whether the driver accepts render targets in the formats a sheet uses. This depends only on the
 * format, so 1 by 1 targets are enough to test it.
 */
export function targetsWork(gl: WebGL2RenderingContext): boolean {
  const probes = [
    createTarget(gl, 1, laidFormat(gl), 1, 1),
    createTarget(gl, 1, fieldFormat(gl), 1, 1),
  ];
  for (const probe of probes) deleteTarget(gl, probe);
  return probes.every((probe) => probe.complete);
}

export function blurSize(width: number, height: number, shrink: number): [number, number] {
  return [Math.ceil(width / shrink), Math.ceil(height / shrink)];
}

export function createSheet(
  gl: WebGL2RenderingContext,
  programs: Programs,
  letters: Path2D,
  frame: InkFrame,
  width: number,
  height: number,
  shrink: number,
): Sheet {
  const small = blurSize(width, height, shrink);
  return {
    programs,
    width,
    height,
    shrink,
    laid: createTarget(gl, 1, laidFormat(gl), width, height),
    letters: lettersTexture(gl, letters, frame, width, height),
    across: createTarget(gl, 1, fieldFormat(gl), ...small),
    field: createTarget(gl, 1, fieldFormat(gl), ...small),
  };
}

export function dropSheet(gl: WebGL2RenderingContext, sheet: Sheet) {
  for (const target of [sheet.laid, sheet.across, sheet.field]) deleteTarget(gl, target);
  gl.deleteTexture(sheet.letters);
}

/** A mask of the letters at the size of the canvas, used to clip the ink. */
function lettersTexture(
  gl: WebGL2RenderingContext,
  letters: Path2D,
  frame: InkFrame,
  width: number,
  height: number,
): WebGLTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) {
    const { scale } = frame;
    context.setTransform(scale, 0, 0, scale, -frame.left * scale, -frame.top * scale);
    context.fill(letters, "nonzero");
  }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  // Flip so that row 0 is at the bottom, matching the render targets.
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}
