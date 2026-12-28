import { createTarget, deleteTarget, type Format, type Target } from "#/gl/targets.ts";

/** The lowest fraction of the canvas resolution the field passes draw at: the field is a blur, so
    it scales up without visible loss. */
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
const FIELD_A_TARGETS = 4;
const FIELD_B_TARGETS = 4;

export interface MeltTargets {
  readonly fieldA: Target;
  readonly fieldB: Target;
  readonly fill: Target;
  /** Makes the targets at least the size of a frame in device pixels, the field ones scaled down
      to fieldSize at a scale. They only grow, so roots of different sizes don't reallocate them. */
  ensure(width: number, height: number, scale: number): void;
  dispose(): void;
}

/** Creates the off-screen targets of the multi-pass melt. The context needs float targets. */
export function createMeltTargets(gl: WebGL2RenderingContext): MeltTargets {
  // The field is read filtered, so it scales up smoothly; the fills are read pixel for pixel.
  const field: Format = { internal: gl.RGBA16F, type: gl.HALF_FLOAT, filter: gl.LINEAR };
  const colour: Format = { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE, filter: gl.NEAREST };

  let fieldA = createTarget(gl, FIELD_A_TARGETS, field, 1, 1);
  let fieldB = createTarget(gl, FIELD_B_TARGETS, field, 1, 1);
  let fill = createTarget(gl, 1, colour, 1, 1);

  return {
    get fieldA() {
      return fieldA;
    },
    get fieldB() {
      return fieldB;
    },
    get fill() {
      return fill;
    },
    ensure(width, height, scale) {
      const [fieldWidth, fieldHeight] = fieldSize(width, height, scale);
      fieldA = grown(gl, fieldA, FIELD_A_TARGETS, field, fieldWidth, fieldHeight);
      fieldB = grown(gl, fieldB, FIELD_B_TARGETS, field, fieldWidth, fieldHeight);
      fill = grown(gl, fill, 1, colour, width, height);
    },
    dispose() {
      for (const target of [fieldA, fieldB, fill]) deleteTarget(gl, target);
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
): Target {
  if (target.width >= width && target.height >= height) return target;
  deleteTarget(gl, target);
  return createTarget(
    gl,
    count,
    format,
    Math.max(target.width, width),
    Math.max(target.height, height),
  );
}
