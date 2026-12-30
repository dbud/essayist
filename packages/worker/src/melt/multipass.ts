import {
  compileProgramSync,
  compilePrograms,
  createUniformLookup,
  type ProgramSource,
} from "#/gl/program.ts";
import { type Target } from "#/gl/targets.ts";

import COMMON from "./common.glsl?raw";
import EDGE from "./edge.frag?raw";
import FIELD from "./field.frag?raw";
import FILL from "./fill.frag?raw";
import FRAGMENT from "./fragment.glsl?raw";
import { FIELD_REACH } from "./layout.ts";
import LONE from "./lone.frag?raw";
import OUTLINE from "./outline.frag?raw";
import { type PackedFrame, type PackedGroup, ROW } from "./pack.ts";
import type { MeltRenderer } from "./renderer.ts";
import RESOLVE_FRAGMENT from "./resolve.frag?raw";
import RESOLVE_VERTEX from "./resolve.vert?raw";
import SHAPE from "./shape.vert?raw";
import { createShapeTexture } from "./shapeTexture.ts";
import { FIELD_SCALE, fieldSize, type MeltTargets } from "./targets.ts";

const VERSION = "#version 300 es";
const ROWS = Object.fromEntries(Object.entries(ROW).map(([name, row]) => [`ROW_${name}`, row]));

const meltSource = (
  vertex: string,
  fragment: string,
  defines: Record<string, number> = {},
): ProgramSource => ({
  vertex: [VERSION, COMMON, vertex].join("\n"),
  fragment: [VERSION, COMMON, FRAGMENT, fragment].join("\n"),
  defines: { FIELD_REACH, ...ROWS, ...defines },
});

const PROGRAM_SOURCES = {
  field: meltSource(SHAPE, FIELD, { QUAD_REACH: 1 }),
  edge: meltSource(SHAPE, EDGE, { QUAD_REACH: 1 }),
  fill: meltSource(SHAPE, FILL, { QUAD_REACH: 0 }),
  resolve: meltSource(RESOLVE_VERTEX, RESOLVE_FRAGMENT),
  lone: meltSource(SHAPE, LONE, { QUAD_REACH: 1 }),
};
const OUTLINE_SOURCE = meltSource(SHAPE, OUTLINE, { QUAD_REACH: 0 });
type Programs = Record<keyof typeof PROGRAM_SOURCES, WebGLProgram>;

// The texels cleared round a group in the field targets, past what the resolve pass reads there.
const FIELD_MARGIN = 2;

// The texture units: the shapes on 0, and the targets the resolve pass reads after them.
const SHAPES_UNIT = 0;
const RESOLVE_INPUTS = [
  "u_field",
  "u_shadowColor",
  "u_shadowBlur",
  "u_ambientColor",
  "u_stroke",
  "u_edge",
  "u_fill",
] as const;

export async function loadMultiPassRenderer(
  gl: WebGL2RenderingContext,
  targets: MeltTargets,
  abortSignal: AbortSignal,
): Promise<MeltRenderer> {
  return createRenderer(gl, targets, await compilePrograms(gl, PROGRAM_SOURCES, abortSignal));
}

/** Draws a frame group by group, each in its own area: the field pass adds up the fields of its
    shapes, the edge pass their strokes and glows where there are any, the fill pass draws their
    crisp edges, and the resolve pass composes the group over the groups before it. See the
    README. */
function createRenderer(
  gl: WebGL2RenderingContext,
  targets: MeltTargets,
  programs: Programs,
): MeltRenderer {
  const vertexArray = gl.createVertexArray();
  const shapes = createShapeTexture(gl);
  const uniform = createUniformLookup(gl);
  let outline: WebGLProgram | null = null;

  gl.useProgram(programs.resolve);
  RESOLVE_INPUTS.forEach((name, i) => {
    gl.uniform1i(uniform(programs.resolve, name), SHAPES_UNIT + 1 + i);
  });

  /** Sets the uniforms every program shares. */
  function useProgram(
    program: WebGLProgram,
    frame: PackedFrame,
    target: readonly [number, number],
  ) {
    gl.useProgram(program);
    const at = (name: string) => uniform(program, name);
    gl.uniform1i(at("u_shapes"), SHAPES_UNIT);
    gl.uniform2f(at("u_size"), frame.width, frame.height);
    gl.uniform2f(at("u_target"), target[0], target[1]);
    return at;
  }

  /** Binds a target, draws into size pixels of it, which span the frame, and limits drawing to the
      area of a group there, counting from the bottom left. Clears that area of every texture of
      the target. */
  function clearArea(
    target: Target,
    group: PackedGroup,
    size: readonly [number, number],
    frame: PackedFrame,
    margin = 0,
  ) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, size[0], size[1]);
    const [scaleX, scaleY] = [size[0] / frame.width, size[1] / frame.height];
    const left = Math.floor(group.left * scaleX);
    const right = Math.ceil(group.right * scaleX);
    const bottom = Math.floor(size[1] - group.bottom * scaleY);
    const top = Math.ceil(size[1] - group.top * scaleY);
    // The margin is cleared too, but not drawn into. Clearing only follows the scissor, so it can
    // reach past the frame, into the rest of the target left over from a larger frame.
    const area = {
      left: Math.max(0, left - margin),
      right: Math.min(target.width, right + margin),
      bottom: Math.max(0, bottom - margin),
      top: Math.min(target.height, top + margin),
    };
    gl.scissor(area.left, area.bottom, area.right - area.left, area.top - area.bottom);
    target.textures.forEach((_, i) => gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, 0]));
    gl.scissor(
      left,
      Math.max(0, bottom),
      right - left,
      Math.min(size[1], top) - Math.max(0, bottom),
    );
  }

  function draw(frame: PackedFrame) {
    const melted = frame.groupList.filter(({ lone }) => !lone);
    const scales = melted.map(({ fieldScale }) => fieldScale);
    const withEdge = melted.some(({ hasEdge }) => hasEdge);
    targets.ensure(frame.width, frame.height, Math.max(FIELD_SCALE, ...scales), withEdge);
    const full = [frame.width, frame.height] as const;

    gl.bindVertexArray(vertexArray);
    shapes.upload(frame, SHAPES_UNIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, frame.width, frame.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);

    for (const group of frame.groupList) {
      if (group.lone) {
        drawLone(frame, group);
        continue;
      }
      const count = group.end - group.start;
      if (group.right <= group.left || group.bottom <= group.top) continue;
      const size = fieldSize(frame.width, frame.height, group.fieldScale);

      // The field and edge passes add up the shapes.
      gl.blendFunc(gl.ONE, gl.ONE);
      for (const [program, target] of [
        [programs.field, targets.field],
        ...(group.hasEdge ? [[programs.edge, targets.edge] as const] : []),
      ] as const) {
        // The resolve pass reads the field filtered, and a device pixel to each side for the
        // slopes, so at the edge of the group it reaches into the texels around it.
        clearArea(target, group, size, frame, FIELD_MARGIN);
        const at = useProgram(program, frame, size);
        gl.uniform1f(at("u_sigma"), group.sigma);
        gl.uniform1i(at("u_start"), group.start);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }

      // The fill pass draws each shape over the ones before it.
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      clearArea(targets.fill, group, full, frame);
      const fillAt = useProgram(programs.fill, frame, full);
      gl.uniform1i(fillAt("u_start"), group.start);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);

      // The resolve pass reads them all and draws the group over the canvas.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, frame.width, frame.height);
      const inputs = [
        ...targets.field.textures,
        ...targets.edge.textures,
        ...targets.fill.textures,
      ];
      inputs.forEach((texture, i) => {
        gl.activeTexture(gl.TEXTURE0 + SHAPES_UNIT + 1 + i);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      const at = useProgram(programs.resolve, frame, full);
      gl.uniform1f(at("u_sigma"), group.sigma);
      gl.uniform1i(at("u_hasEdge"), group.hasEdge ? 1 : 0);
      gl.uniform2f(at("u_fieldSize"), targets.field.width, targets.field.height);
      // The exact ratio of the field to the frame, as its size is rounded up to whole pixels.
      gl.uniform2f(at("u_fieldScale"), size[0] / frame.width, size[1] / frame.height);
      gl.uniform1f(at("u_grain"), frame.grain);
      gl.uniform4f(at("u_rect"), group.left, group.top, group.right, group.bottom);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // The next group draws into these targets, which mustn't stay bound for reading.
      inputs.forEach((_, i) => {
        gl.activeTexture(gl.TEXTURE0 + SHAPES_UNIT + 1 + i);
        gl.bindTexture(gl.TEXTURE_2D, null);
      });
    }

    gl.disable(gl.SCISSOR_TEST);
    if (frame.debug) drawOutlines(frame);
    gl.disable(gl.BLEND);
  }

  /** Draws a run of lone shapes onto the canvas. */
  function drawLone(frame: PackedFrame, { start, end }: PackedGroup) {
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.scissor(0, 0, frame.width, frame.height);
    const at = useProgram(programs.lone, frame, [frame.width, frame.height]);
    gl.uniform1i(at("u_start"), start);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, end - start);
  }

  /** Outlines every shape of the frame, over the canvas. */
  function drawOutlines(frame: PackedFrame) {
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    outline ??= compileProgramSync(gl, "outline", OUTLINE_SOURCE);
    const at = useProgram(outline, frame, [frame.width, frame.height]);
    gl.uniform1i(at("u_start"), 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, frame.groupList.at(-1)?.end ?? 0);
  }

  function dispose() {
    shapes.dispose();
    gl.deleteVertexArray(vertexArray);
    for (const program of [...Object.values(programs), outline]) gl.deleteProgram(program);
  }

  return { draw, dispose };
}
