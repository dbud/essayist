/**
 * Enables rendering to 16-bit float textures and returns whether the browser supports it. Either
 * extension is enough: both allow blending into 16-bit float targets, so no separate blending
 * extension is needed.
 */
export function enableFloatTargets(gl: WebGL2RenderingContext): boolean {
  return ["EXT_color_buffer_float", "EXT_color_buffer_half_float"].some(
    (name) => gl.getExtension(name) !== null,
  );
}
