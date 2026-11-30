import type { Ductus, Stretch } from "@essayist/quill/types";

import { SOAK_SCALE } from "./ink-gl.ts";

/**
 * The nib at every font unit or so of the way, in writing order: where it is, its half axes and
 * angle, when the pen gets there, and its soak: how long the nib takes to pass over a place on its
 * path, its own length along the way it moves divided by its speed, in milliseconds.
 */
export interface Stamps {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly a: Float32Array;
  readonly b: Float32Array;
  readonly angle: Float32Array;
  readonly time: Float32Array;
  readonly soak: Float32Array;
}

/** The value at u of a clamped cubic B-spline, by de Boor's algorithm. */
function spline(knots: readonly number[], controls: ArrayLike<number>, u: number): number {
  const count = controls.length;
  let span = 3;
  while (span < count - 1 && u >= knots[span + 1]) span++;
  const d = [0, 1, 2, 3].map((j) => controls[span - 3 + j]);
  for (let r = 1; r <= 3; r++) {
    for (let j = 3; j >= r; j--) {
      const i = span - 3 + j;
      const left = knots[i];
      const right = knots[i + 4 - r];
      const share = right > left ? (u - left) / (right - left) : 0;
      d[j] = (1 - share) * d[j - 1] + share * d[j];
    }
  }
  return d[3];
}

/** The value at u of evenly spaced values over 0 to 1, linearly in between. */
function table(values: readonly number[], u: number): number {
  const place = u * (values.length - 1);
  const i = Math.min(Math.floor(place), values.length - 2);
  return values[i] + (place - i) * (values[i + 1] - values[i]);
}

/**
 * The nibs of a stretch at evenly spaced values of its parameter, close enough together that
 * neighbours are no more than a font unit or so apart: as many as its control polygon is long.
 */
function sample(stretch: Stretch, columns: number[][]) {
  const xs = stretch.path.filter((_, i) => i % 2 === 0);
  const ys = stretch.path.filter((_, i) => i % 2 === 1);
  let reach = 0;
  for (let i = 1; i < xs.length; i++) reach += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  const count = Math.max(2, Math.ceil(reach));
  const first = columns[0].length;
  for (let k = 0; k <= count; k++) {
    const u = k / count;
    const row = [
      spline(stretch.knots, xs, u),
      spline(stretch.knots, ys, u),
      spline(stretch.knots, stretch.a, u),
      spline(stretch.knots, stretch.b, u),
      spline(stretch.knots, stretch.angle, u),
      table(stretch.time, u),
    ];
    row.forEach((value, column) => columns[column].push(value));
  }
  const [x, y, a, b, angle, time] = columns;
  for (let k = 0; k <= count; k++) {
    const before = first + Math.max(k - 1, 0);
    const after = first + Math.min(k + 1, count);
    const i = first + k;
    const dx = x[after] - x[before];
    const dy = y[after] - y[before];
    const speed = Math.hypot(dx, dy) / Math.max(time[after] - time[before], 1e-6);
    // the half length of the nib along the way it moves
    const turn = Math.atan2(dy, dx) - angle[i];
    const along = Math.hypot(a[i] * Math.cos(turn), b[i] * Math.sin(turn));
    columns[6].push((2 * along) / Math.max(speed, 1e-6));
  }
}

/** All the nibs of a ductus, in writing order. */
export function stamps(ductus: Ductus): Stamps {
  const columns: number[][] = [[], [], [], [], [], [], []];
  for (const stroke of ductus.strokes) {
    for (const stretch of stroke.stretches) sample(stretch, columns);
  }
  const [x, y, a, b, angle, time, soak] = columns.map((c) => Float32Array.from(c));
  return { x, y, a, b, angle, time, soak };
}

/** The first stamp the pen has not reached by the time. */
export function reached(all: Stamps, time: number): number {
  let low = 0;
  let high = all.time.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (all.time[middle] <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

function ellipse(context: CanvasRenderingContext2D, all: Stamps, i: number) {
  context.beginPath();
  context.ellipse(all.x[i], all.y[i], all.a[i], all.b[i], all.angle[i], 0, 2 * Math.PI);
  context.fill();
}

/**
 * Lays the ink of the nibs from first to end for the ink pass: each nib an ellipse carrying its
 * soak in red, as 1 - exp(-soak / SOAK_SCALE), and where nibs overlap the larger soak stays, so the
 * soak is even across a stroke and its coverage sharp.
 */
export function layInk(context: CanvasRenderingContext2D, all: Stamps, first: number, end: number) {
  context.globalCompositeOperation = "lighten";
  for (let i = first; i < end; i++) {
    const red = Math.round(255 * (1 - Math.exp(-all.soak[i] / SOAK_SCALE)));
    context.fillStyle = `rgb(${red} 0 0)`;
    ellipse(context, all, i);
  }
}

/** Paints the nibs from first to end in a single flat colour, where the ink pass can't run. */
export function paintFlat(
  context: CanvasRenderingContext2D,
  all: Stamps,
  first: number,
  end: number,
) {
  for (let i = first; i < end; i++) ellipse(context, all, i);
}
