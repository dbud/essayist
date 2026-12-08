import { Exit, Result, Schema } from "effect";
import { parseDocument } from "yaml";

import { describeCause } from "#/errors.ts";

/** Run input for every template: the essay with numbered lines. */
export const ESSAY = "essay";

const Models = Schema.NonEmptyArray(Schema.NonEmptyString);

export const StepFields = Schema.Struct({
  /** Blocks are joined with blank lines. */
  prompt: Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)]),
  output: Schema.NonEmptyString,
  models: Schema.optionalKey(Models),
  system: Schema.optionalKey(Schema.String),
});

/** Other fields belong to the output type of the step. */
export const PassStep = Schema.StructWithRest(StepFields, [
  Schema.Record(Schema.String, Schema.Json),
]);
export type PassStep = typeof PassStep.Type;

export const PassDocument = Schema.Struct({
  name: Schema.NonEmptyString,
  models: Models,
  system: Schema.optionalKey(Schema.String),
  /** Id of the step with the run result. */
  result: Schema.NonEmptyString,
  /** Descriptions by label. */
  labels: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** JSON Schema by type name. */
  types: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Json)),
  ),
  /** By step id, in document order. */
  steps: Schema.Record(Schema.String, PassStep),
});
export type PassDocument = typeof PassDocument.Type;

export class PassInvalidError extends Schema.TaggedError<PassInvalidError>()("PassInvalidError", {
  problems: Schema.Array(Schema.String),
}) {
  override get message() {
    return ["The pass is invalid:", ...this.problems.map((problem) => `- ${problem}`)].join("\n");
  }
}

/** Fails with all YAML syntax errors, or, when there are none, with all schema errors. */
export function parsePass(text: string): Result.Result<PassDocument, PassInvalidError> {
  const yaml = parseDocument(text);
  if (yaml.errors.length > 0) {
    return Result.fail(
      new PassInvalidError({ problems: yaml.errors.map(({ message }) => message) }),
    );
  }
  const decoded = Schema.decodeUnknownExit(PassDocument)(yaml.toJS(), { errors: "all" });
  if (Exit.isFailure(decoded)) {
    return Result.fail(
      new PassInvalidError({ problems: describeCause(decoded.cause).split("\n") }),
    );
  }
  return Result.succeed(decoded.value);
}
