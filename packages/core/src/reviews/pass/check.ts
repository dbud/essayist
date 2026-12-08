import { Array as Arr, Exit, Result, Schema } from "effect";

import { describeCause } from "#/errors.ts";
import { artifactTypeFromJsonSchema } from "#/flow/artifact.ts";
import { templateRefs } from "#/text/template.ts";

import {
  ESSAY,
  type PassDocument,
  PassInvalidError,
  type PassStep,
  StepFields,
} from "./document.ts";
import { builtInOutputs, type OutputType } from "./outputs.ts";

export interface CheckedStep {
  readonly id: string;
  readonly step: PassStep;
  readonly output: OutputType;
  readonly fields: unknown;
  /** Referenced steps and run inputs, in order of first reference. */
  readonly inputs: readonly string[];
}

export interface CheckedPass {
  readonly document: PassDocument;
  readonly steps: readonly CheckedStep[];
}

/** Letters, digits, `_` and `-`, without dots, so `{{id.field}}` reads one way only. */
const STEP_ID = /^[A-Za-z_][\w-]*$/;

/** Fails with every problem in the pass. */
export function checkPass(document: PassDocument): Result.Result<CheckedPass, PassInvalidError> {
  const [passTypes, typeProblems] = Arr.partition(
    Object.entries(document.types ?? {}),
    ([name, schema]) => passType(name, schema),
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
  schema: Readonly<Record<string, Schema.Json>>,
): Result.Result<readonly [string, OutputType], string> {
  if (Object.hasOwn(builtInOutputs, name)) {
    return Result.fail(`type "${name}": the name of a built-in type`);
  }
  return artifactTypeFromJsonSchema(name, schema).pipe(
    Result.map(
      ({ schema: translated }) =>
        [name, { schema: translated, fields: Schema.Struct({}) }] as const,
    ),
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
  if (id === ESSAY) problems.push(`"${ESSAY}" is the name of the run input`);

  const output = Object.hasOwn(types, step.output) ? types[step.output] : undefined;
  const fields =
    output === undefined
      ? Result.fail([`unknown output type "${step.output}"`])
      : decodeFields(output, step);
  if (Result.isFailure(fields)) problems.push(...fields.failure);
  else problems.push(...(output?.check?.(fields.success, document) ?? []));

  const values =
    output !== undefined && Result.isSuccess(fields)
      ? (output.values?.(fields.success, document) ?? {})
      : {};
  const inputs = checkRefs(id, step, document, values, earlier);
  if (Result.isFailure(inputs)) problems.push(...inputs.failure);

  if (
    output === undefined ||
    Result.isFailure(fields) ||
    Result.isFailure(inputs) ||
    problems.length > 0
  ) {
    return Result.fail(problems.map((problem) => `step "${id}": ${problem}`));
  }
  return Result.succeed({ id, step, output, fields: fields.success, inputs: inputs.success });
}

/** The fields of the step beyond the core ones, decoded by its output type. */
function decodeFields(
  output: OutputType,
  step: PassStep,
): Result.Result<unknown, readonly string[]> {
  const extra = Object.fromEntries(
    Object.entries(step).filter(([key]) => !Object.hasOwn(StepFields.fields, key)),
  );
  const decoded = Schema.decodeUnknownExit(output.fields)(extra, {
    errors: "all",
    onExcessProperty: "error",
  });
  return Exit.isFailure(decoded)
    ? Result.fail([describeCause(decoded.cause)])
    : Result.succeed(decoded.value);
}

/** Referenced steps and run inputs, or problems with the references. */
function checkRefs(
  id: string,
  step: PassStep,
  document: PassDocument,
  values: Readonly<Record<string, unknown>>,
  earlier: readonly string[],
): Result.Result<readonly string[], readonly string[]> {
  const inputs = new Set<string>();
  const problems: string[] = [];
  const blocks = typeof step.prompt === "string" ? [step.prompt] : step.prompt;
  for (const template of [step.system ?? document.system ?? "", ...blocks]) {
    const { refs, errors } = templateRefs(template);
    problems.push(...errors.map(({ message }) => message));
    for (const { name } of refs) {
      if (name === ESSAY || earlier.includes(name)) inputs.add(name);
      else if (!Object.hasOwn(values, name)) problems.push(unresolved(name, id, document));
    }
  }
  return problems.length > 0 ? Result.fail(problems) : Result.succeed([...inputs]);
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
