/**
 * Compiles and links a shader program, adding a #define for each entry in `defines`. Returns null
 * on failure and logs the error, prefixed with `label`.
 */
export function compileProgram(
  gl: WebGL2RenderingContext,
  label: string,
  vertex: string,
  fragment: string,
  defines: Record<string, number> = {},
): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (shader === null) return null;
    gl.shaderSource(shader, withDefines(source, defines));
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(`${label} shader:`, gl.getShaderInfoLog(shader));
      return null;
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(`${label} program:`, gl.getProgramInfoLog(program));
    return null;
  }
  return program;
}

/** Inserts the #defines after the #version line, which must come first. */
function withDefines(source: string, defines: Record<string, number>): string {
  const [version, ...rest] = source.split("\n");
  const lines = Object.entries(defines).map(([name, value]) => `#define ${name} ${value}`);
  return [version, ...lines, ...rest].join("\n");
}
