import { grownSide, START_SIZE } from "#/gl/surface.ts";
import { createTarget, deleteTarget, type Format, type Target } from "#/gl/targets.ts";

/** The lowest fraction of the canvas resolution for the field and edge passes. The field is a blur,
    so it scales up without visible loss. */
export const FIELD_SCALE = 0.25;
// The fewest field texels a sigma spans. With fewer, the outline shows the texels.
const MIN_SIGMA_TEXELS = 1.5;

/** The fraction of the canvas resolution to draw the field of a sigma in device pixels at. */
export function fieldScaleOf(sigma: number): number {
  return Math.min(Math.max(MIN_SIGMA_TEXELS / sigma, FIELD_SCALE), 1);
}

/** The size in pixels of the field of a frame of a size, at a scale. */
export function fieldSize(width: number, height: number, scale: number): [number, number] {
  return [Math.ceil(width * scale), Math.ceil(height * scale)];
}

/** The textures each pass draws into, as in the README. */
const FIELD_TARGETS = 4;
const EDGE_TARGETS = 2;

export interface MeltTargets {
  readonly field: Target;
  /** As large as the field target after ensure with withEdge. */
  readonly edge: Target;
  readonly fill: Target;
  /** Makes the targets at least the size of a frame in device pixels, the field and edge ones
      scaled down to fieldSize at a scale, and the edge one only withEdge. They only grow, so roots
      of different sizes don't reallocate them. */
  ensure(width: number, height: number, scale: number, withEdge: boolean): void;
  dispose(): void;
}

/** Creates the off-screen targets of the multi-pass melt. The context needs float targets. */
export function createMeltTargets(gl: WebGL2RenderingContext): MeltTargets {
  // The field is read filtered, so it scales up smoothly; the fills are read pixel for pixel.
  const float: Format = { internal: gl.RGBA16F, type: gl.HALF_FLOAT, filter: gl.LINEAR };
  const colour: Format = { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE, filter: gl.NEAREST };

  const { width: startWidth, height: startHeight } = START_SIZE;
  const fieldStart = fieldSize(startWidth, startHeight, FIELD_SCALE);
  let field = createTarget(gl, FIELD_TARGETS, float, ...fieldStart);
  let edge = createTarget(gl, EDGE_TARGETS, float, ...fieldStart);
  let fill = createTarget(gl, 1, colour, startWidth, startHeight);

  return {
    get field() {
      return field;
    },
    get edge() {
      return edge;
    },
    get fill() {
      return fill;
    },
    ensure(width, height, scale, withEdge) {
      const [fieldWidth, fieldHeight] = fieldSize(width, height, scale);
      field = grown(gl, field, FIELD_TARGETS, float, fieldWidth, fieldHeight, FIELD_SCALE);
      // The resolve pass reads both at the same coordinates, so they have to be the same size.
      if (withEdge && (edge.width !== field.width || edge.height !== field.height)) {
        deleteTarget(gl, edge);
        edge = createTarget(gl, EDGE_TARGETS, float, field.width, field.height);
      }
      fill = grown(gl, fill, 1, colour, width, height);
    },
    dispose() {
      for (const target of [field, edge, fill]) deleteTarget(gl, target);
    },
  };
}

function grown(
  gl: WebGL2RenderingContext,
  target: Target,
  count: number,
  format: Format,
  width: number,
  height: number,
  scale = 1,
): Target {
  if (target.width >= width && target.height >= height) return target;
  deleteTarget(gl, target);
  return createTarget(
    gl,
    count,
    format,
    grownSide(target.width, width, scale),
    grownSide(target.height, height, scale),
  );
}
