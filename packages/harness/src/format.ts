import {
  pluralize,
  type ReviewProgress,
  type ReviewRun,
  type RunReport,
  type StepReport,
} from "@essayist/core";
import { Option } from "effect";

/** Formats a review with the marks, rejections and invalid replies of each step, and its result. */
export function formatReview({
  run,
  report: { steps, totals },
}: {
  readonly run: ReviewRun;
  readonly report: RunReport;
}): string {
  return [
    `run ${run.id} ${run.status}`,
    ...Option.toArray(run.error),
    ...steps.map(formatStep),
    ...Option.toArray(run.result).map(
      ({ type, data }) => `# ${type}\n\n${JSON.stringify(data, null, 2)}`,
    ),
    `${count(totals.modelCalls, "model call")}, ${totals.inputTokens} tokens in, ${totals.outputTokens} out`,
  ].join("\n\n");
}

function formatStep({ id, state, commits, invalidReplies }: StepReport): string {
  return [
    `# ${id}: ${state}`,
    ...invalidReplies.map(({ error }) => `invalid reply: ${error}`),
    ...commits.flatMap(({ placed, rejected }, round) => {
      const title = round === 0 ? "" : `repair ${round}: `;
      return [
        `${title}${count(placed.length, "mark")} placed, ${rejected.length} rejected`,
        ...placed.map((mark) => formatMark(mark)),
        ...rejected.map((mark) => `${formatMark(mark)}\n  rejected: ${mark.reason}`),
      ];
    }),
  ].join("\n\n");
}

const formatMark = (mark: { label: string; selectedText: string; comment: string }) =>
  `[${mark.label}] "${mark.selectedText}"\n  ${mark.comment}`;

/** Formats the progress of a review, with a line per step. */
export function formatProgress({
  run,
  path,
  progress,
}: {
  readonly run: ReviewRun;
  readonly path: string;
  readonly progress: ReviewProgress;
}): string {
  return [
    `${path}: run ${run.id} ${run.status}, ${count(progress.marksPlaced, "mark")}`,
    ...progress.units.map(({ id, state }) => `  ${id} ${state}`),
  ].join("\n");
}

const count = (amount: number, noun: string) => `${amount} ${pluralize(amount, noun)}`;
