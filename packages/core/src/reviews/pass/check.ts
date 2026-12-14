import { Array as Arr, Exit, Result, Schema } from "effect";

import { describeCause } from "#/errors.ts";
import { fromJsonSchema } from "#/json_schema.ts";
import { builtInOutputs } from "#/reviews/outputs/builtins.ts";
import type { Commit } from "#/reviews/outputs/commit.ts";
import { fieldsOf, type OutputType, type PassContext } from "#/reviews/outputs/types.ts";
import { runInputs } from "#/reviews/steps.ts";
import { templateRefs } from "#/text/template.ts";

import { type Binding, type Bindings, local, upstream } from "./bindings.ts";
import {
  extraFields,
  type PassDocument,
  PassInvalidError,
  parsePass,
  type PassStep,
  type Prompt,
} from "./document.ts";

export interface CheckedStep {
  readonly id: string;
  readonly step: PassStep;
  readonly output: OutputType;
  readonly fields: unknown;
  /** Bindings of the names the system prompt and the prompt reference, in order of first
   * reference. */
  readonly bindings: Bindings;
  readonly repair?: CheckedRepair;
}

export interface CheckedRepair {
  readonly rounds: number;
  readonly prompt: Prompt;
  /** Bindings of the names the system prompt and the repair prompt reference. */
  readonly bindings: Bindings;
}

export interface CheckedPass {
  readonly document: PassDocument;
  readonly steps: readonly CheckedStep[];
}

/** The pass with `model` for every step, in place of the models of the pass and its steps. */
export function withModel({ document, steps }: CheckedPass, model: string): CheckedPass {
  return {
    document: { ...document, models: [model] },
    steps: steps.map((checked) => ({ ...checked, step: { ...checked.step, models: [model] } })),
  };
}

interface TypedStep {
  readonly output: OutputType;
  readonly fields: unknown;
}

/** Letters, digits, `_` and `-`, without dots, so `{{id.field}}` reads one way only. */
const STEP_ID = /^[A-Za-z_][\w-]*$/;

/** Bindings for every template of every step. */
const RUN_BINDINGS: Bindings = Object.fromEntries(
  runInputs.map(({ kind }) => [kind, upstream(kind)]),
);

/** Bindings of a repair prompt, beside those of its step. */
function repairPromptBindings(commit: Commit): Bindings {
  return { rejected: local(commit.rejected.type) };
}

/** Parses a pass and checks it. A pass that fails to parse is not checked. */
export function readPass(text: string): Result.Result<CheckedPass, PassInvalidError> {
  return parsePass(text).pipe(Result.flatMap(checkPass));
}

/** Fails with every problem in the pass. */
export function checkPass(document: PassDocument): Result.Result<CheckedPass, PassInvalidError> {
  const [passTypes, typeProblems] = Arr.partition(
    Object.entries(document.types ?? {}),
    ([name, jsonSchema]) => passType(name, jsonSchema),
  );
  const types: Readonly<Record<string, OutputType>> = {
    ...builtInOutputs,
    ...Object.fromEntries(passTypes),
  };
  const ids = Object.keys(document.steps);
  const [steps, stepProblems] = Arr.partition(Object.entries(document.steps), ([id, step], index) =>
    checkStep(id, step, document, types, ids.slice(0, index)),
  );
  const problems = [...typeProblems, ...stepProblems.flat(), ...checkResult(document)];
  return problems.length > 0
    ? Result.fail(new PassInvalidError({ problems }))
    : Result.succeed({ document, steps });
}

/** A type the pass defines, under its name. */
function passType(
  name: string,
  jsonSchema: Schema.JsonObject,
): Result.Result<readonly [string, OutputType], string> {
  if (Object.hasOwn(builtInOutputs, name)) {
    return Result.fail(`type "${name}": the name of a built-in type`);
  }
  return fromJsonSchema(jsonSchema).pipe(
    Result.map((schema) => [name, { schema, jsonSchema }] as const),
    Result.mapError((error) => `type "${name}": ${error.message}`),
  );
}

function checkStep(
  id: string,
  step: PassStep,
  document: PassDocument,
  types: Readonly<Record<string, OutputType>>,
  earlier: readonly string[],
): Result.Result<CheckedStep, readonly string[]> {
  const problems: string[] = [];
  if (!STEP_ID.test(id)) problems.push("the id is not a name");
  if (Object.hasOwn(RUN_BINDINGS, id)) problems.push(`"${id}" is the name of a run input`);

  const context: PassContext = { labels: document.labels ?? {} };
  const typed = typeStep(step, types);
  if (Result.isFailure(typed)) problems.push(...typed.failure);
  else problems.push(...(typed.success.output.check?.(typed.success.fields, context) ?? []));
  const commit = Result.isSuccess(typed) ? typed.success.output.commit : undefined;
  if (step.repair !== undefined && Result.isSuccess(typed) && commit === undefined) {
    problems.push(`repair: output type "${step.output}" has no commit`);
  }

  const typeBindings = Result.isSuccess(typed)
    ? (typed.success.output.bindings?.(typed.success.fields, context) ?? {})
    : {};
  const base = baseBindings(earlier);
  problems.push(...clashes(base, typeBindings));
  const visible: Bindings = { ...base, ...typeBindings };
  const system = checkRefs(id, [step.system ?? document.system ?? ""], document, visible);
  const prompt = checkRefs(id, step.prompt, document, visible);
  const repairPrompt =
    step.repair === undefined || commit === undefined
      ? Result.succeed({})
      : checkRefs(id, step.repair.prompt, document, {
          ...visible,
          ...repairPromptBindings(commit),
        });
  for (const checked of [system, prompt, repairPrompt]) {
    if (Result.isFailure(checked)) problems.push(...checked.failure);
  }

  if (problems.length > 0) {
    return Result.fail(problems.map((problem) => `step "${id}": ${problem}`));
  }
  return Result.all({ typed, system, prompt, repairPrompt }).pipe(
    Result.map((checked): CheckedStep => ({
      id,
      step,
      ...checked.typed,
      bindings: { ...checked.system, ...checked.prompt },
      ...(step.repair === undefined
        ? {}
        : {
            repair: {
              rounds: step.repair.rounds ?? 1,
              prompt: step.repair.prompt,
              bindings: { ...checked.system, ...checked.repairPrompt },
            },
          }),
    })),
  );
}

/** Output type of the step and its decoded extra fields. */
function typeStep(
  step: PassStep,
  types: Readonly<Record<string, OutputType>>,
): Result.Result<TypedStep, readonly string[]> {
  if (!Object.hasOwn(types, step.output)) {
    return Result.fail([`unknown output type "${step.output}"`]);
  }
  const output = types[step.output];
  const decoded = Schema.decodeUnknownExit(fieldsOf(output))(extraFields(step), {
    errors: "all",
    onExcessProperty: "error",
  });
  return Exit.isFailure(decoded)
    ? Result.fail([describeCause(decoded.cause)])
    : Result.succeed({ output, fields: decoded.value });
}

/** The run inputs and the earlier steps. */
function baseBindings(earlier: readonly string[]): Bindings {
  return { ...RUN_BINDINGS, ...Object.fromEntries(earlier.map((id) => [id, upstream(id)])) };
}

function clashes(base: Bindings, typeBindings: Bindings): readonly string[] {
  return Object.keys(typeBindings)
    .filter((name) => Object.hasOwn(base, name))
    .map((name) => `the output type binds "${name}", a name already in use`);
}

/** Bindings of the names `templates` reference, in order of first reference. */
function checkRefs(
  id: string,
  templates: readonly string[],
  document: PassDocument,
  visible: Bindings,
): Result.Result<Bindings, readonly string[]> {
  const referenced: Record<string, Binding> = {};
  const problems: string[] = [];
  for (const template of templates) {
    const { refs, errors } = templateRefs(template);
    problems.push(...errors.map(({ message }) => message));
    for (const { name } of refs) {
      if (Object.hasOwn(visible, name)) referenced[name] = visible[name];
      else problems.push(unresolved(name, id, document));
    }
  }
  return problems.length > 0 ? Result.fail(problems) : Result.succeed(referenced);
}

function unresolved(name: string, id: string, document: PassDocument): string {
  if (name === id) return `{{${name}}} refers to the step itself`;
  if (Object.hasOwn(document.steps, name)) return `{{${name}}} refers to a later step`;
  return `{{${name}}} refers to nothing`;
}

function checkResult({ result, steps }: PassDocument): readonly string[] {
  return Object.hasOwn(steps, result) ? [] : [`result: no step "${result}"`];
}
