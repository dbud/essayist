import type { GpuTask } from "./shared.ts";

/**
 * Starts to compile and link a shader program, with a #define for each entry in `defines`. On
 * failure, `finish` logs the error, prefixed with `label`. Without KHR_parallel_shader_compile,
 * `isReady` is always true and `finish` may block the page.
 */
export function compileInBackground(
  gl: WebGL2RenderingContext,
  label: string,
  vertex: string,
  fragment: string,
  defines: Record<string, number> = {},
): GpuTask<WebGLProgram> {
  const parallelCompile = gl.getExtension("KHR_parallel_shader_compile");
  const program = gl.createProgram();
  const shaders = (
    [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const
  ).flatMap(([type, source]) => {
    const shader = gl.createShader(type);
    if (shader === null) return [];
    gl.shaderSource(shader, withDefines(source, defines));
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    return [shader];
  });
  gl.linkProgram(program);

  const cancel = () => {
    for (const shader of shaders) gl.deleteShader(shader);
    gl.deleteProgram(program);
  };
  return {
    isReady: () =>
      parallelCompile === null ||
      Boolean(gl.getProgramParameter(program, parallelCompile.COMPLETION_STATUS_KHR)),
    finish() {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const logs = shaders.map((shader) => gl.getShaderInfoLog(shader));
        console.error(`${label} program:`, ...logs, gl.getProgramInfoLog(program));
        cancel();
        return null;
      }
      for (const shader of shaders) gl.deleteShader(shader);
      return program;
    },
    cancel,
  };
}

/** Compiles and links a program as `compileInBackground`, and blocks the page until it is ready. */
export function compileBlocking(
  ...args: Parameters<typeof compileInBackground>
): WebGLProgram | null {
  return compileInBackground(...args).finish();
}

/** Inserts the #defines after the #version line, which must come first. */
function withDefines(source: string, defines: Record<string, number>): string {
  const [version, ...rest] = source.split("\n");
  const lines = Object.entries(defines).map(([name, value]) => `#define ${name} ${value}`);
  return [version, ...lines, ...rest].join("\n");
}
