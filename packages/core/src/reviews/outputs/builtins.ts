import { marksOutput } from "./marks.ts";
import { summaryOutput } from "./summary.ts";
import { textOutput } from "./text.ts";
import type { OutputType } from "./types.ts";

export const builtInOutputs: Readonly<Record<string, OutputType>> = {
  marks: marksOutput,
  summary: summaryOutput,
  text: textOutput,
};
