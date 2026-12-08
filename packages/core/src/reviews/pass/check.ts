import { Array as Arr, Exit, Result, Schema } from "effect";

import { describeCause } from "#/errors.ts";
import { fromJsonSchema } from "#/json_schema.ts";
import { type Bindings, local, upstream } from "#/reviews/pipeline/bindings.ts";
import { templateRefs } from "#/text/template.ts";

import {
  ESSAY,
  extraFields,
  type PassDocument,
  PassInvalidError,
  type PassStep,
} from "./document.ts";
import { builtInOutputs, type OutputType } from "./outputs.ts";

export interface CheckedStep {
  readonly id: string;
  readonly step: PassStep;
  readonly output: OutputType;
  readonly fields: unknown;
  readonly bindings: Bindings;
  /** Nodes of the referenced inputs, in order of first reference. */
  readonly inputs: readonly string[];
  /** Nodes of the inputs of the repair prompt. */
  readonly repairInputs: readonly string[];
}

export interface CheckedPass {
  readonly document: PassDocument;
  readonly steps: readonly CheckedStep[];
}

interface TypedStep {
  readonly output: OutputType;
  readonly fields: unknown;
}

/** Letters, digits, `_` and `-`, without dots, so `{{id.field}}` reads one way only. */
const STEP_ID = /^[A-Za-z_][\w-]*$/;

/** Bindings for every template of every step. */
const RUN_BINDINGS: Bindings = { [ESSAY]: upstream(ESSAY) };

/** Bindings of a repair prompt, beside those of its step. */
function repairBindings(output: string): Bindings {
  return { rejected: local(`${output}.rejected`) };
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
    Result.map((schema) => [name, { schema, jsonSchema, fields: Schema.Struct({}) }] as const),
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

  const typed = typeStep(step, types);
  if (Result.isFailure(typed)) problems.push(...typed.failure);
  else problems.push(...(typed.success.output.check?.(typed.success.fields, document) ?? []));
  if (step.repair !== undefined && Result.isSuccess(typed) && !typed.success.output.commits) {
    problems.push(`repair: output type "${step.output}" has no commit`);
  }

  const typeBindings = Result.isSuccess(typed)
    ? (typed.success.output.bindings?.(typed.success.fields, document) ?? {})
    : {};
  const base = baseBindings(earlier);
  problems.push(...clashes(base, typeBindings));
  const bindings: Bindings = { ...base, ...typeBindings };
  const systemInputs = checkRefs(id, [step.system ?? document.system ?? ""], document, bindings);
  const promptInputs = checkRefs(id, step.prompt, document, bindings);
  const repairPromptInputs =
    step.repair === undefined
      ? Result.succeed([])
      : checkRefs(id, step.repair.prompt, document, {
          ...bindings,
          ...repairBindings(step.output),
        });
  for (const checked of [systemInputs, promptInputs, repairPromptInputs]) {
    if (Result.isFailure(checked)) problems.push(...checked.failure);
  }

  if (problems.length > 0) {
    return Result.fail(problems.map((problem) => `step "${id}": ${problem}`));
  }
  return Result.all({ typed, systemInputs, promptInputs, repairPromptInputs }).pipe(
    Result.map((checked) => ({
      id,
      step,
      ...checked.typed,
      bindings,
      inputs: union(checked.systemInputs, checked.promptInputs),
      repairInputs: union(checked.systemInputs, checked.repairPromptInputs),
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
  const decoded = Schema.decodeUnknownExit(output.fields)(extraFields(step), {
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

/** Nodes of the referenced inputs, or problems with the references. */
function checkRefs(
  id: string,
  templates: readonly string[],
  document: PassDocument,
  bindings: Bindings,
): Result.Result<readonly string[], readonly string[]> {
  const inputs = new Set<string>();
  const problems: string[] = [];
  for (const template of templates) {
    const { refs, errors } = templateRefs(template);
    problems.push(...errors.map(({ message }) => message));
    for (const { name } of refs) {
      const binding = Object.hasOwn(bindings, name) ? bindings[name] : undefined;
      if (binding === undefined) problems.push(unresolved(name, id, document));
      else if (binding.kind === "upstream") inputs.add(binding.nodeId);
    }
  }
  return problems.length > 0 ? Result.fail(problems) : Result.succeed([...inputs]);
}

function union(first: readonly string[], second: readonly string[]): readonly string[] {
  return [...new Set([...first, ...second])];
}

function unresolved(name: string, id: string, document: PassDocument): string {
  if (name === id) return `{{${name}}} refers to the step itself`;
  if (Object.hasOwn(document.steps, name)) return `{{${name}}} refers to a later step`;
  return `{{${name}}} refers to nothing`;
}

function checkResult({ result, steps }: PassDocument): readonly string[] {
  if (!Object.hasOwn(steps, result)) return [`result: no step "${result}"`];
  const { output } = steps[result];
  return output === "summary" ? [] : [`result: step "${result}" writes "${output}", not a summary`];
}
