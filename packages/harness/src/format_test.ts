import { Option } from "effect";
import { expect, test } from "vitest";

import { formatReview } from "./format.ts";

const mark = { selectedText: "Drafts lie.", comment: "Say how.", label: "argument" };

test("formatReview -- shows what each step wrote and where each mark is", () => {
  const text = formatReview({
    run: { id: "r1", status: "completed", error: Option.none() },
    report: {
      totals: { modelCalls: 3, inputTokens: 120, outputTokens: 40, cost: 0 },
      steps: [
        {
          id: "analyze",
          state: "completed",
          commits: [],
          invalidReplies: [],
          outputs: [
            { type: "analysis", data: { thesis: "Drafts are raw." }, producedBy: "analyze" },
          ],
        },
        {
          id: "argument",
          state: "completed",
          invalidReplies: [{ type: "invalid_reply", raw: "Sure!", error: "not JSON" }],
          outputs: [
            {
              type: "marks",
              data: [
                { ...mark, line: 3 },
                { ...mark, line: 8 },
              ],
              producedBy: "argument",
            },
          ],
          commits: [
            {
              placed: [{ ...mark, line: 3 }],
              rejected: [{ ...mark, line: 9, reason: "selected text not found" }],
            },
            { placed: [{ ...mark, line: 8 }], rejected: [] },
          ],
        },
        {
          id: "synthesize",
          state: "completed",
          commits: [],
          invalidReplies: [],
          outputs: [{ type: "summary", data: { summary: "First.\n\nSecond." }, producedBy: "s" }],
        },
      ],
    },
  });

  expect(text).toBe(
    [
      "run r1 completed: 3 model calls, 120 tokens in, 40 out",
      "# analyze: completed",
      "thesis: Drafts are raw.",
      "# argument: completed, 2 marks placed, 1 rejected",
      "invalid reply: not JSON",
      'line 3 [argument] "Drafts lie."\n  Say how.',
      'line 9? [argument] "Drafts lie."\n  Say how.\n  rejected: selected text not found',
      "repair 1:",
      'line 8 [argument] "Drafts lie."\n  Say how.',
      "# synthesize: completed",
      "summary: |-\n  First.\n\n  Second.",
    ].join("\n\n"),
  );
});
