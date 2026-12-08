import { marksOutput } from "./marks.ts";
import { summaryOutput } from "./summary.ts";
import { textOutput } from "./text.ts";
import type { OutputType } from "./types.ts";

export const builtInOutputs = {
  marks: marksOutput,
  summary: summaryOutput,
  text: textOutput,
} satisfies Readonly<Record<string, OutputType>>;
