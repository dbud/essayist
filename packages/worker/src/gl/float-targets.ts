/**
 * Enables rendering into 16-bit float textures, and tells whether the browser allows it. Either
 * extension does: 16-bit float targets can be blended under both, so no blending extension is
 * needed.
 */
export function enableFloatTargets(gl: WebGL2RenderingContext): boolean {
  return ["EXT_color_buffer_float", "EXT_color_buffer_half_float"].some(
    (name) => gl.getExtension(name) !== null,
  );
}
