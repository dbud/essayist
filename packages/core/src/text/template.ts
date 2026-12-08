import { Option, Result, Schema } from "effect";
import { stringify } from "yaml";

export interface TemplateRef {
  readonly name: string;
  readonly path: readonly string[];
}

export class TemplateError extends Schema.TaggedError<TemplateError>()("TemplateError", {
  /** The text between the braces. */
  ref: Schema.String,
  reason: Schema.String,
}) {
  override get message() {
    return `{{${this.ref}}}: ${this.reason}`;
  }
}

/** `indent` is the whitespace before a reference that starts its line. */
const REFERENCE = /(?<indent>^[ \t]*)?\{\{(?<ref>.*?)\}\}/gm;
const NAME_AND_PATH = /^[A-Za-z_][\w-]*(?:\.[\w-]+)*$/;

/** In order of first appearance, without repeats. Fails with every malformed reference. */
export function templateRefs(
  template: string,
): Result.Result<TemplateRef[], readonly TemplateError[]> {
  const refs = new Map<string, TemplateRef>();
  const errors: TemplateError[] = [];
  for (const match of template.matchAll(REFERENCE)) {
    const text = (match.groups?.ref ?? "").trim();
    const ref = parseRef(text);
    if (Result.isFailure(ref)) errors.push(new TemplateError({ ref: text, reason: ref.failure }));
    else if (!refs.has(text)) refs.set(text, ref.success);
  }
  return errors.length > 0 ? Result.fail(errors) : Result.succeed([...refs.values()]);
}

/** A string as it is; any other value as YAML. */
export function renderValue(value: unknown): string {
  return typeof value === "string" ? value : stringify(value).trimEnd();
}

/** Fills each reference with the value `lookup` gives for its name, followed along its path. A
 * reference with only whitespace before it on its line indents every line of its value by that
 * whitespace. Fails with every reference that is malformed or can't be filled. */
export function renderTemplate(
  template: string,
  lookup: (name: string) => Option.Option<unknown>,
  render: (value: unknown) => string = renderValue,
): Result.Result<string, readonly TemplateError[]> {
  const errors: TemplateError[] = [];
  const rendered = template.replace(
    REFERENCE,
    (match, indent: string | undefined, inner: string) => {
      const text = inner.trim();
      const value = resolve(text, lookup);
      if (Result.isFailure(value)) {
        errors.push(new TemplateError({ ref: text, reason: value.failure }));
        return match;
      }
      const filled = render(value.success);
      return indent === undefined ? filled : indent + indentLines(filled, indent);
    },
  );
  return errors.length > 0 ? Result.fail(errors) : Result.succeed(rendered);
}

/** Every line after the first, leaving empty lines empty. */
function indentLines(text: string, indent: string): string {
  return text.replaceAll(/\n(?=.)/g, `\n${indent}`);
}

function parseRef(text: string): Result.Result<TemplateRef, string> {
  if (!NAME_AND_PATH.test(text)) return Result.fail("not a name or a dotted path");
  const [name, ...path] = text.split(".");
  return Result.succeed({ name, path });
}

function resolve(
  text: string,
  lookup: (name: string) => Option.Option<unknown>,
): Result.Result<unknown, string> {
  const ref = parseRef(text);
  if (Result.isFailure(ref)) return ref;
  const { name, path } = ref.success;
  const found = lookup(name);
  if (Option.isNone(found)) return Result.fail(`nothing named "${name}"`);
  return follow(found.value, path);
}

function follow(value: unknown, path: readonly string[]): Result.Result<unknown, string> {
  let current = value;
  for (const key of path) {
    if (current === null || typeof current !== "object" || !Object.hasOwn(current, key)) {
      return Result.fail(`no field "${key}"`);
    }
    current = Reflect.get(current, key);
  }
  return Result.succeed(current);
}
