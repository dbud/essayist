import { mapValues } from "@std/collections";

import { framesUntil } from "#/utils/frames.ts";

export interface ProgramSource {
  readonly vertex: string;
  readonly fragment: string;
  /** Added to both shaders as #defines. */
  readonly defines?: Readonly<Record<string, number>>;
}

/**
 * Compiles and links several programs at the same time, in the background where the browser has
 * KHR_parallel_shader_compile. If any of them fails, or on abort, all are deleted and the promise
 * rejects.
 */
export async function compilePrograms<K extends string>(
  gl: WebGL2RenderingContext,
  sources: Readonly<Record<K, ProgramSource>>,
  abortSignal: AbortSignal,
): Promise<Record<K, WebGLProgram>> {
  const parallelCompile = gl.getExtension("KHR_parallel_shader_compile");
  const isCompiled = (program: WebGLProgram) =>
    parallelCompile === null ||
    Boolean(gl.getProgramParameter(program, parallelCompile.COMPLETION_STATUS_KHR));

  const programs = mapValues(sources, (source: ProgramSource) => startCompiling(gl, source));
  const entries = Object.entries<WebGLProgram>(programs);
  const shaders = entries.flatMap(([, program]) => gl.getAttachedShaders(program) ?? []);
  try {
    await framesUntil(() => entries.every(([, program]) => isCompiled(program)), abortSignal);
    for (const [name, program] of entries) assertLinked(gl, name, program);
    return programs;
  } catch (error) {
    for (const [, program] of entries) gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

/** Compiles and links a program synchronously. Throws if it fails. */
export function compileProgramSync(
  gl: WebGL2RenderingContext,
  name: string,
  source: ProgramSource,
): WebGLProgram {
  const program = startCompiling(gl, source);
  const shaders = gl.getAttachedShaders(program) ?? [];
  try {
    assertLinked(gl, name, program);
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

/** Finds the locations of uniforms by name and keeps them, as asking for one can block until the
    GPU process answers. */
export function createUniformLookup(gl: WebGL2RenderingContext) {
  const known = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  return (program: WebGLProgram, name: string): WebGLUniformLocation | null =>
    known
      .getOrInsertComputed(program, () => new Map())
      .getOrInsertComputed(name, () => gl.getUniformLocation(program, name));
}

/** Starts to compile and link a program, without checking the result. */
function startCompiling(gl: WebGL2RenderingContext, source: ProgramSource): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, body] of [
    [gl.VERTEX_SHADER, source.vertex],
    [gl.FRAGMENT_SHADER, source.fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (shader === null) continue;
    gl.shaderSource(shader, withDefines(body, source.defines ?? {}));
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return program;
}

function assertLinked(gl: WebGL2RenderingContext, name: string, program: WebGLProgram) {
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  const shaderLogs = (gl.getAttachedShaders(program) ?? []).map((it) => gl.getShaderInfoLog(it));
  const logs = [...shaderLogs, gl.getProgramInfoLog(program)].filter(Boolean);
  throw new Error([`The ${name} program failed to compile.`, ...logs].join("\n"));
}

/** Inserts the #defines after the #version line, which must come first. */
function withDefines(source: string, defines: Readonly<Record<string, number>>): string {
  const [version, ...rest] = source.split("\n");
  const lines = Object.entries(defines).map(([name, value]) => `#define ${name} ${value}`);
  return [version, ...lines, ...rest].join("\n");
}
