import { assert, assertEquals } from "@std/assert";
import { Result } from "effect";
import { test } from "vitest";

import { readPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";

import { agentflowDefinition } from "./agentflow.ts";

const compiled = (yaml: string) => {
  const checked = readPass(yaml);
  assert(Result.isSuccess(checked), Result.isFailure(checked) ? checked.failure.message : "");
  return compilePass(checked.success);
};

const SOURCE = `agentflow-beta TB

global
  essay@{ shape: input }
end`;

test("agentflowDefinition -- draws a single-node step bare under the run inputs", () => {
  const pass = compiled(`
name: Short
models: [m/a]
result: synthesize
steps:
  synthesize:
    prompt: "Summarize {{essay}}"
    output: summary
`);

  assertEquals(
    agentflowDefinition(pass),
    `${SOURCE}

synthesize@{ shape: task }

essay --> synthesize`,
  );
});

test("agentflowDefinition -- draws the nodes of a step in a container named by the step", () => {
  const pass = compiled(`
name: Review
models: [m/a]
result: synthesize
labels:
  grammar: Grammar
steps:
  mechanics:
    prompt: "{{labels}} {{essay}}"
    output: marks
    labels: [grammar]
    repair:
      prompt: "{{rejected}}"
  synthesize:
    prompt: "Summarize {{mechanics}}"
    output: summary
`);

  assertEquals(
    agentflowDefinition(pass),
    `${SOURCE}

flow mechanics["mechanics"]
  mechanics_call["mechanics.call"]@{ shape: task }
  mechanics_commit["mechanics.commit"]@{ shape: action }
  mechanics_repair1["mechanics.repair1"]@{ shape: task }
  mechanics_commit1["mechanics.commit1"]@{ shape: action }
  mechanics@{ shape: input }

  mechanics_call --> mechanics_commit
  mechanics_commit --> mechanics_repair1
  mechanics_repair1 --> mechanics_commit1
  mechanics_commit --> mechanics
  mechanics_commit1 --> mechanics
end

synthesize@{ shape: task }

essay --> mechanics_call
mechanics --> synthesize`,
  );
});
