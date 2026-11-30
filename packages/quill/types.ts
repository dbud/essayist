/**
 * The ductus of some text: the pen strokes that write it, as the quill pipeline exports them.
 * Coordinates are font units with y going down, as in SVG; times are milliseconds.
 */
export interface Ductus {
  /** The box the letters fit in, as an SVG viewBox: x, y, width and height. */
  readonly viewBox: string;
  /**
   * The letters, to be filled nonzero: each glyph's holes wind the other way and cut holes, and
   * where glyphs overlap, their ink adds up.
   */
  readonly ink: string;
  /** When the pen lifts after the last stroke. */
  readonly duration: number;
  /** The strokes in writing order. */
  readonly strokes: readonly Stroke[];
}

/**
 * A stroke: the pen moves at a steady pace from its start for its duration, through its stretches
 * one after another. Stretches meet end to end where the pen turns back on itself.
 */
export interface Stroke {
  readonly start: number;
  readonly duration: number;
  readonly stretches: readonly Stretch[];
}

/**
 * A smooth stretch of a stroke: clamped cubic B-splines on shared knots, over a parameter from 0 to
 * 1, for the path of the pen and for its nib, an ellipse with half axes a and b and its first axis
 * at angle radians. The pen paints what the nib covers as it moves.
 */
export interface Stretch {
  readonly knots: readonly number[];
  /** The control points of the path, x and y one after another. */
  readonly path: readonly number[];
  readonly a: readonly number[];
  readonly b: readonly number[];
  readonly angle: readonly number[];
}
