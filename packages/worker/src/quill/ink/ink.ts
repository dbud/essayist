/**
 * Liquid ink, drawn in the shared WebGL context.
 *
 * Each Quill draws its nibs into a texture as the pen reaches them, keeping the maximum coverage
 * and soak where nibs overlap. Every frame, that coverage is clipped to the letters, weighted by
 * soak, blurred at a reduced resolution and thresholded at 0.5. Like surface tension, this rounds
 * the outline, merges nearby strokes and swells the ink into blobs where the pen slows down or
 * stops. Low-frequency noise makes the outline slightly irregular. All lengths are in font units,
 * so the ink looks the same at any size.
 */

import type { Stamps } from "#/quill/stamps.ts";

import { blurField, clearNibs, cutOutline, layNibs } from "./passes.ts";
import { inkPipeline, type InkPipeline } from "./pipeline.ts";
import { createSheet, dropSheet, type Sheet } from "./sheet.ts";

export interface InkLook {
  /** Blur radius (sigma) in font units: how far the ink spreads into a smooth outline. */
  readonly spread: number;
  /** How much slow pen movement (a long soak) thickens the ink. */
  readonly swell: number;
  /** How strongly noise distorts the outline. */
  readonly wobble: number;
}

export const DEFAULT_LOOK: InkLook = { spread: 10, swell: 1.35, wobble: 0.72 };

/**
 * The position of the canvas in font units: its top-left corner, and its scale in pixels per font
 * unit.
 */
export interface InkFrame {
  readonly left: number;
  readonly top: number;
  readonly scale: number;
}

export interface Ink {
  /**
   * Draws the nibs since the last call up to `end`, then renders the ink into `output` at the size
   * of its canvas, in `colour` (RGB from 0 to 1). Returns false unless the ink is ready.
   */
  draw(
    output: CanvasRenderingContext2D,
    frame: InkFrame,
    all: Stamps,
    end: number,
    look: InkLook,
    colour: readonly [number, number, number],
  ): boolean;
  /** Clears all drawn nibs, for when the writing goes back in time. */
  clear(): void;
  release(): void;
}

/**
 * Creates the ink for a Quill. Returns null without WebGL2. The Quill paints flat unless the ink
 * is ready.
 */
export function createInk(letters: Path2D): Ink | null {
  const handle = inkPipeline.acquire();
  if (handle === null) return null;
  let sheet: Sheet | null = null;
  // Number of nibs drawn into the sheet so far.
  let laid = 0;

  /**
   * Returns the sheet for this size and blur. A new sheet is created when either changes or after
   * the context is restored, and all nibs are drawn again.
   */
  function sheetFor(
    gl: WebGL2RenderingContext,
    pipeline: InkPipeline,
    frame: InkFrame,
    width: number,
    height: number,
    shrink: number,
  ): Sheet {
    const same = sheet?.pipeline === pipeline;
    if (same && sheet?.width === width && sheet.height === height && sheet.shrink === shrink) {
      return sheet;
    }
    // Resources from a lost context are already gone, so only a sheet from the current one is
    // deleted.
    if (same && sheet !== null) dropSheet(gl, sheet);
    laid = 0;
    sheet = createSheet(gl, pipeline, letters, frame, width, height, shrink);
    return sheet;
  }

  return {
    draw(output, frame, all, end, look, colour) {
      const { width, height } = output.canvas;
      // A hidden canvas has no pixels, and WebGL rejects textures of zero size.
      if (width === 0 || height === 0) return true;
      const sigma = Math.max(look.spread, 0.25) * frame.scale;
      const shrink = Math.max(1, Math.floor(sigma / 2));
      return handle.render(
        width,
        height,
        (gl, pipeline) => {
          const current = sheetFor(gl, pipeline, frame, width, height, shrink);
          layNibs(gl, current, frame, all, laid, end);
          laid = Math.max(laid, end);
          blurField(gl, current, sigma, look.swell);
          cutOutline(gl, current, frame, look, colour);
        },
        output,
      );
    },
    clear() {
      laid = 0;
      const current = sheet;
      if (current === null) return;
      handle.run((gl, pipeline) => {
        if (current.pipeline === pipeline) clearNibs(gl, current);
      });
    },
    release() {
      const current = sheet;
      sheet = null;
      if (current !== null) {
        handle.run((gl, pipeline) => {
          if (current.pipeline === pipeline) dropSheet(gl, current);
        });
      }
      handle.release();
    },
  };
}
