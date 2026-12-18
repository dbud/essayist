import { computeDiff } from "./diff.ts";
import { runDiffCases } from "./diff_cases.ts";
import { IndexedText } from "./indexed.ts";

runDiffCases("computeDiff", (before, after) =>
  computeDiff(new IndexedText(before), new IndexedText(after)),
);
