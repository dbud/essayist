/**
 * The stub model: answers every structured call deterministically from its schema, so reviews run
 * end to end without a model provider. Values follow the shape of the schema. A field annotated
 * with `stub` takes real material from the prompt instead: `quote` the first words of a numbered
 * line, `line` the number of that line, `label` an entry of a `- label: description` list. Delays
 * and made-up quotes let a dev exercise slow runs and repair rounds.
 */

import { Effect, Result, Schema, SchemaAST } from "effect";

import { annotationsOf } from "./instructions.ts";
import { type ModelCallRecord, ModelClient, StructuredParseError } from "./service.ts";

export interface StubModelOptions {
  /** Simulated thinking time per model call, reported as the call duration. */
  readonly delayMs?: number;
  /** Quotes per answer that match no text, so repair rounds run. */
  readonly faultyProposals?: number;
}

const STUB_MODEL = "stub";

/** Words per quote; a prefix that ends on a word boundary stays an exact substring of its line. */
const QUOTE_WORDS = 8;

/** Items per array. */
const ARRAY_ITEMS = 2;

/** Made-up quotes start with this, so a prompt that repeats one is a repair. */
const GHOST = "ghost span";

interface NumberedLine {
  readonly n: number;
  readonly text: string;
}

/** Material from the prompt for annotated fields. */
interface Material {
  readonly lines: readonly NumberedLine[];
  readonly labels: readonly string[];
  /** Number of made-up quotes per answer. */
  readonly ghosts: number;
}

function materialOf(input: string, faulty: number): Material {
  const lines = [...input.matchAll(/^ *(\d+): (.*)$/gm)]
    .map((match) => ({ n: Number(match[1]), text: match[2] }))
    .filter(({ text }) => text.trim() !== "");
  const prose = lines.filter(({ text }) => !text.trimStart().startsWith("#"));
  // An entry with a number value is a YAML field, not a label.
  const labels = [...input.matchAll(/^\s*- ([A-Za-z][\w-]*): (.*)$/gm)]
    .filter((match) => !/^\d+$/.test(match[2].trim()))
    .map((match) => match[1]);
  return {
    lines: prose.length > 0 ? prose : lines,
    labels: [...new Set(labels)],
    ghosts: input.includes(GHOST) ? 0 : faulty,
  };
}

/** A value of `ast`, for the array item at `item`. Types outside the switch give null. */
function fake(ast: SchemaAST.AST, name: string, material: Material, item: number): unknown {
  const stub = annotationsOf(ast).stub;
  if (stub !== undefined) return fakeFromPrompt(stub, name, material, item);
  switch (ast._tag) {
    case "Objects":
      return Object.fromEntries(
        ast.propertySignatures.flatMap((property) => {
          const optional = property.type.context?.isOptional === true;
          const key = String(property.name);
          return optional && annotationsOf(property.type).stub === undefined
            ? []
            : [[key, fake(property.type, key, material, item)]];
        }),
      );
    case "Arrays":
      return [
        ...ast.elements.map((element, index) => fake(element, name, material, index)),
        ...(ast.rest.length === 0
          ? []
          : Array.from({ length: ARRAY_ITEMS }, (_, index) =>
              fake(ast.rest[0], name, material, index),
            )),
      ];
    case "Union":
      return fake(
        ast.types.find((type) => !SchemaAST.isNull(type)) ?? ast.types[0],
        name,
        material,
        item,
      );
    case "Literal":
      return ast.literal;
    case "String":
      return `Stub ${name}.`;
    case "Number":
      return 1;
    case "Boolean":
      return true;
    default:
      return null;
  }
}

function fakeFromPrompt(stub: unknown, name: string, material: Material, item: number): unknown {
  const line = material.lines.length > 0 ? material.lines[item % material.lines.length] : undefined;
  switch (stub) {
    case "quote":
      if (item < material.ghosts || line === undefined) return `${GHOST} ${item + 1}`;
      return line.text.trim().split(/\s+/).slice(0, QUOTE_WORDS).join(" ");
    case "line":
      return line?.n ?? 1;
    case "label":
      return material.labels.length > 0
        ? material.labels[item % material.labels.length]
        : `Stub ${name}.`;
    default:
      return `Stub ${name}.`;
  }
}

export function createStubModelClient(options: StubModelOptions = {}) {
  const delayMs = options.delayMs ?? 0;
  const faultyProposals = options.faultyProposals ?? 0;
  return ModelClient.of({
    callModelStructured: (input, schema, _models, callOptions) =>
      Effect.gen(function* () {
        if (callOptions?.onPrompt) yield* callOptions.onPrompt(input);
        if (delayMs > 0) yield* Effect.sleep(delayMs);
        const call: ModelCallRecord = { model: STUB_MODEL, durationMs: delayMs };
        if (callOptions?.onModelCall) yield* callOptions.onModelCall(call);
        const reply = fake(schema.ast, "value", materialOf(input, faultyProposals), 0);
        const parsed = Schema.decodeUnknownResult(schema)(reply);
        if (Result.isFailure(parsed)) {
          return yield* Effect.fail(
            new StructuredParseError({
              raw: JSON.stringify(reply),
              detail: parsed.failure.message,
            }),
          );
        }
        return parsed.success;
      }),
  });
}
