import { Exit, Result, Schema, SchemaTransformation } from "effect";
import { parseDocument } from "yaml";

import { describeCause } from "#/errors.ts";
import type { ReviewStepKind, reviewSteps } from "#/reviews/pipeline/steps.ts";

/**
 * The inputs of a run, by the name templates use, with the kind of the node that outputs each: the
 * essay with numbered lines, the brief of the version, and the files and reviews given to the run.
 */
export const RUN_INPUTS = {
  essay: "source",
  brief: "brief",
  attachments: "attachments",
  reviews: "reviews",
} as const satisfies Readonly<Record<string, ReviewStepKind>>;

type RunInputName = keyof typeof RUN_INPUTS;

type ConfigOf<K extends ReviewStepKind> = (typeof reviewSteps)[K]["config"]["Type"];

/** Values for the run inputs, each the config of its node. An input whose step takes no config has
 * no value, and an input without a value gets `{}`. */
export type RunInputValues = {
  readonly [K in RunInputName]?: keyof ConfigOf<(typeof RUN_INPUTS)[K]> extends never
    ? never
    : ConfigOf<(typeof RUN_INPUTS)[K]>;
};

const Models = Schema.NonEmptyArray(Schema.NonEmptyString);

const Blocks = Schema.NonEmptyArray(Schema.String);

/** A single block or a list of blocks, decoded as a list. Blocks are joined with blank lines. */
export const Prompt = Schema.Union([Schema.String, Blocks]).pipe(
  Schema.decodeTo(
    Blocks,
    SchemaTransformation.transform<typeof Blocks.Type, string | typeof Blocks.Type>({
      decode: (prompt) => (typeof prompt === "string" ? [prompt] : prompt),
      encode: (blocks) => (blocks.length === 1 ? blocks[0] : blocks),
    }),
  ),
);
export type Prompt = typeof Prompt.Type;

export const StepFields = Schema.Struct({
  prompt: Prompt,
  output: Schema.NonEmptyString,
  models: Schema.optionalKey(Models),
  system: Schema.optionalKey(Schema.String),
  /** Repair rounds for rejected items; one round by default. */
  repair: Schema.optionalKey(
    Schema.Struct({
      rounds: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
      prompt: Prompt,
    }),
  ),
});

/** Other fields belong to the output type of the step. */
export const PassStep = Schema.StructWithRest(StepFields, [Schema.JsonObject]);
export type PassStep = typeof PassStep.Type;

/** Fields of the step beyond those of `StepFields`. */
export function extraFields(step: PassStep): Schema.JsonObject {
  return Object.fromEntries(
    Object.entries(step).filter(([key]) => !Object.hasOwn(StepFields.fields, key)),
  );
}

export const PassDocument = Schema.Struct({
  name: Schema.NonEmptyString,
  models: Models,
  system: Schema.optionalKey(Schema.String),
  /** Id of the step with the run result. */
  result: Schema.NonEmptyString,
  /** Descriptions by label. */
  labels: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** JSON Schema by type name. */
  types: Schema.optionalKey(Schema.Record(Schema.String, Schema.JsonObject)),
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
