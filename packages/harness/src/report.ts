import { type Mark, pluralize, type ReviewRun } from "@essayist/core";
import { Option } from "effect";

/** Formats a settled run with its marks, error and result. */
export function formatRun(run: ReviewRun, marks: ReadonlyArray<Mark>): string {
  const count = `${marks.length} ${pluralize(marks.length, "mark")}`;
  return [
    `run ${run.id} ${run.status}, ${count}`,
    ...Option.toArray(run.error),
    ...marks.map((mark) => `[${mark.label}] "${mark.selectedText}"\n  ${mark.comment}`),
    ...Option.toArray(run.result).map(
      ({ type, data }) => `${type}: ${JSON.stringify(data, null, 2)}`,
    ),
  ].join("\n\n");
}
