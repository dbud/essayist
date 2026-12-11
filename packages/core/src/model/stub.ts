/**
 * The stub model: answers every structured call deterministically from its schema, so reviews run
 * end to end without a model provider. Values follow the shape of the schema. A field annotated
 * with `x-stub`, a JSON Schema extension that pass types can use too, takes real material from the
 * prompt instead: `quote` a phrase of a numbered line, `line` the number of that line, `comment`
 * a note naming both, `label` an entry of a `- label: description` list. Delays and made-up quotes
 * are for trying out slow runs and repair rounds.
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

/** Words per quote. */
const QUOTE_WORDS = 5;

/** Items per array, outside a repair. */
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
  /** Index of the line the first item quotes, so steps with different labels quote different
   * lines. */
  readonly offset: number;
  /** Number of made-up quotes per answer. */
  readonly ghosts: number;
  /** Items per array. In a repair, the number of made-up quotes in the prompt. */
  readonly items: number;
}

const LABEL_ENTRY = /^\s*- ([A-Za-z][\w-]*): .+$/;

function materialOf(input: string, faulty: number): Material {
  const numbered = [...input.matchAll(/^ *(\d+): (.*)$/gm)]
    .map((match) => ({ n: Number(match[1]), text: match[2] }))
    .filter(({ text }) => text.trim() !== "");
  const prose = numbered.filter(({ text }) => !text.trimStart().startsWith("#"));
  const lines = prose.length > 0 ? prose : numbered;
  const labels = firstLabelList(input);
  const repeated = new Set(input.match(new RegExp(`${GHOST} \\d+`, "g"))).size;
  return {
    lines,
    labels,
    offset: lines.length > 0 ? codeSum(labels.join()) % lines.length : 0,
    ghosts: repeated > 0 ? 0 : faulty,
    items: repeated > 0 ? repeated : ARRAY_ITEMS,
  };
}

function codeSum(text: string): number {
  let sum = 0;
  for (let index = 0; index < text.length; index++) sum += text.charCodeAt(index);
  return sum;
}

/** The names of the first run of `- label: description` lines. Lists further down, such as YAML
 * of rejected marks, are left out. */
function firstLabelList(input: string): readonly string[] {
  const labels: string[] = [];
  for (const line of input.split("\n")) {
    const entry = LABEL_ENTRY.exec(line);
    if (entry !== null) labels.push(entry[1]);
    else if (labels.length > 0) break;
  }
  return labels;
}

/** A value of `ast`, for the array item at `item`. Types outside the switch give null. */
function fake(ast: SchemaAST.AST, name: string, material: Material, item: number): unknown {
  const stub = annotationsOf(ast)["x-stub"];
  if (stub !== undefined) return fakeFromPrompt(stub, name, material, item);
  switch (ast._tag) {
    case "Objects":
      return Object.fromEntries(
        ast.propertySignatures.flatMap((property) => {
          const optional = property.type.context?.isOptional === true;
          const key = String(property.name);
          return optional && annotationsOf(property.type)["x-stub"] === undefined
            ? []
            : [[key, fake(property.type, key, material, item)]];
        }),
      );
    case "Arrays":
      return [
        ...ast.elements.map((element, index) => fake(element, name, material, index)),
        ...(ast.rest.length === 0
          ? []
          : Array.from({ length: material.items }, (_, index) =>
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
  const line =
    material.lines.length > 0
      ? material.lines[(material.offset + item) % material.lines.length]
      : undefined;
  switch (stub) {
    case "quote":
      if (item < material.ghosts || line === undefined) return `${GHOST} ${item + 1}`;
      return phraseOf(line.text, material.offset + item);
    case "comment":
      if (item < material.ghosts || line === undefined) return "Stub note on a made-up quote.";
      return `Stub note on line ${line.n}: "${phraseOf(line.text, material.offset + item)}"`;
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

/** A phrase of the line starting at a word picked by `pick`, cut from the line itself, so it is an
 * exact substring whatever the spacing. */
function phraseOf(text: string, pick: number): string {
  const words = [...text.matchAll(/\S+/g)];
  const length = Math.min(QUOTE_WORDS, words.length);
  const start = pick % (words.length - length + 1);
  const first = words[start];
  const last = words[start + length - 1];
  return text.slice(first.index, last.index + last[0].length);
}

export function createStubModelClient(options: StubModelOptions = {}) {
  const delayMs = options.delayMs ?? 0;
  const faultyProposals = options.faultyProposals ?? 0;
  return ModelClient.of({
    callModelStructured: Effect.fn("ModelClient.callModelStructured")(
      function* (input, schema, _models, callOptions) {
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
      },
    ),
  });
}
