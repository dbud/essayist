import {
  type MarksCommit,
  type PlacedMark,
  pluralize,
  type RejectedMark,
  type ReviewProgress,
  type ReviewRun,
  type RunReport,
  type StepReport,
  type TraceTotals,
} from "@essayist/core";
import { Option } from "effect";
import { stringify } from "yaml";

/** Formats a review: what each step wrote, the marks it placed and rejected, and the replies
 * that did not fit the schema. */
export function formatReview({
  run,
  report: { steps, totals },
}: {
  readonly run: Pick<ReviewRun, "id" | "status" | "error">;
  readonly report: RunReport;
}): string {
  return [
    `run ${run.id} ${run.status}: ${formatUsage(totals)}`,
    ...Option.toArray(run.error),
    ...steps.map(formatStep),
  ].join("\n\n");
}

const formatUsage = ({ modelCalls, inputTokens, outputTokens }: TraceTotals) =>
  `${count(modelCalls, "model call")}, ${inputTokens} tokens in, ${outputTokens} out`;

/** A step that places marks shows its commits; any other step shows what it wrote. */
function formatStep(step: StepReport): string {
  return [
    formatHeading(step),
    ...(step.commits.length > 0
      ? []
      : step.outputs.map(({ data }) => stringify(data, { lineWidth: 0 }).trimEnd())),
    ...step.invalidReplies.map(({ error }) => `invalid reply: ${error}`),
    ...step.commits.flatMap(formatMarks),
  ].join("\n\n");
}

function formatHeading({ id, state, commits }: StepReport): string {
  if (commits.length === 0) return `# ${id}: ${state}`;
  const placed = commits.flatMap((commit) => commit.placed).length;
  const rejected = commits.flatMap((commit) => commit.rejected).length;
  return `# ${id}: ${state}, ${count(placed, "mark")} placed, ${rejected} rejected`;
}

/** The marks of a reply. The reply of a repair round gets a heading of its own. */
const formatMarks = ({ placed, rejected }: MarksCommit, round: number) => [
  ...(round === 0 ? [] : [`repair ${round}:`]),
  ...placed.map((mark) => formatMark(`line ${mark.line}`, mark)),
  ...rejected.map(
    (mark) => `${formatMark(`line ${mark.line ?? ""}?`, mark)}\n  rejected: ${mark.reason}`,
  ),
];

const formatMark = (place: string, { label, selectedText, comment }: PlacedMark | RejectedMark) =>
  `${place} [${label}] "${selectedText}"\n  ${comment}`;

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
