import { type Mark, pluralize, type ReviewProgress, type ReviewRun } from "@essayist/core";
import { Option } from "effect";

/** Formats a settled run with its marks, error and result. */
export function formatRun(run: ReviewRun, marks: ReadonlyArray<Mark>): string {
  return [
    `run ${run.id} ${run.status}, ${countMarks(marks.length)}`,
    ...Option.toArray(run.error),
    ...marks.map((mark) => `[${mark.label}] "${mark.selectedText}"\n  ${mark.comment}`),
    ...Option.toArray(run.result).map(
      ({ type, data }) => `${type}: ${JSON.stringify(data, null, 2)}`,
    ),
  ].join("\n\n");
}

/** Formats the progress of a run of the file at `path`, with a line per step. */
export function formatProgress(
  run: ReviewRun,
  path: string,
  { units, marksPlaced }: ReviewProgress,
): string {
  return [
    `${path}: run ${run.id} ${run.status}, ${countMarks(marksPlaced)}`,
    ...units.map(({ id, state }) => `  ${id} ${state}`),
  ].join("\n");
}

const countMarks = (count: number) => `${count} ${pluralize(count, "mark")}`;
