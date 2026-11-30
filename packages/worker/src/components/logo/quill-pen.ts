import type { Ductus, Stretch } from "@essayist/quill/types";

/**
 * The nib at every font unit or so of the way, in writing order: where it is, its half axes and
 * angle, and when the pen gets there, in milliseconds.
 */
export interface Stamps {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly a: Float32Array;
  readonly b: Float32Array;
  readonly angle: Float32Array;
  readonly time: Float32Array;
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

interface Sampled {
  x: number[];
  y: number[];
  a: number[];
  b: number[];
  angle: number[];
  along: number[];
}

/**
 * A stretch at evenly spaced values of its parameter, close enough together that neighbouring nibs
 * are no more than a font unit or so apart: as many places as its control polygon is long.
 */
function sample(stretch: Stretch): Sampled {
  const xs = stretch.path.filter((_, i) => i % 2 === 0);
  const ys = stretch.path.filter((_, i) => i % 2 === 1);
  let reach = 0;
  for (let i = 1; i < xs.length; i++) reach += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  const count = Math.max(2, Math.ceil(reach));
  const found: Sampled = { x: [], y: [], a: [], b: [], angle: [], along: [] };
  for (let k = 0; k <= count; k++) {
    const u = k / count;
    const x = spline(stretch.knots, xs, u);
    const y = spline(stretch.knots, ys, u);
    const last = found.x.length - 1;
    const step = last < 0 ? 0 : Math.hypot(x - found.x[last], y - found.y[last]);
    found.x.push(x);
    found.y.push(y);
    found.a.push(spline(stretch.knots, stretch.a, u));
    found.b.push(spline(stretch.knots, stretch.b, u));
    found.angle.push(spline(stretch.knots, stretch.angle, u));
    found.along.push((last < 0 ? 0 : found.along[last]) + step);
  }
  return found;
}

/**
 * All the nibs of a ductus, in writing order: within a stroke the pen keeps a steady pace, so a
 * nib's time is its share of the way along the stroke.
 */
export function stamps(ductus: Ductus): Stamps {
  const columns: number[][] = [[], [], [], [], [], []];
  for (const stroke of ductus.strokes) {
    const stretches = stroke.stretches.map(sample);
    const total = stretches.reduce((sum, s) => sum + s.along[s.along.length - 1], 0) || 1;
    let before = 0;
    for (const s of stretches) {
      for (let i = 0; i < s.x.length; i++) {
        const time = stroke.start + (stroke.duration * (before + s.along[i])) / total;
        const row = [s.x[i], s.y[i], s.a[i], s.b[i], s.angle[i], time];
        row.forEach((value, column) => columns[column].push(value));
      }
      before += s.along[s.along.length - 1];
    }
  }
  const [x, y, a, b, angle, time] = columns.map((c) => Float32Array.from(c));
  return { x, y, a, b, angle, time };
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

/** Paints the nibs from first to end: each a filled ellipse, all of them in a single fill. */
export function paint(context: CanvasRenderingContext2D, all: Stamps, first: number, end: number) {
  if (end <= first) return;
  context.beginPath();
  for (let i = first; i < end; i++) {
    context.moveTo(
      all.x[i] + all.a[i] * Math.cos(all.angle[i]),
      all.y[i] + all.a[i] * Math.sin(all.angle[i]),
    );
    context.ellipse(all.x[i], all.y[i], all.a[i], all.b[i], all.angle[i], 0, 2 * Math.PI);
  }
  context.fill();
}
