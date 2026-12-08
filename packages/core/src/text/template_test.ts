import { assertEquals } from "@std/assert";
import { Option, Result } from "effect";
import { test } from "vitest";

import { renderTemplate, templateRefs } from "./template.ts";

const values: Record<string, unknown> = {
  essay: "     1: A first draft.",
  analyze: { thesis: "Drafts are raw material.", claims: ["one", "two"] },
};

const lookup = (name: string) =>
  Object.hasOwn(values, name) ? Option.some(values[name]) : Option.none();

const messages = <A>(result: Result.Result<A, readonly Error[]>) =>
  Result.isFailure(result) ? result.failure.map((error) => error.message) : [];

test("templateRefs -- in order of first appearance, without repeats", () => {
  assertEquals(
    templateRefs("{{ analyze.thesis }} then {{essay}}, again {{analyze.thesis}} and {{analyze}}")
      .refs,
    [
      { name: "analyze", path: ["thesis"] },
      { name: "essay", path: [] },
      { name: "analyze", path: [] },
    ],
  );
});

test("templateRefs -- reports every malformed reference beside the well-formed ones", () => {
  const { refs, errors } = templateRefs("{{ analyze thesis }} and {{}} and {{essay}}");
  assertEquals(refs, [{ name: "essay", path: [] }]);
  assertEquals(
    errors.map(({ message }) => message),
    ["{{analyze thesis}}: not a name or a dotted path", "{{}}: not a name or a dotted path"],
  );
});

test("renderTemplate -- inserts strings as they are and other values as YAML", () => {
  assertEquals(
    renderTemplate("Essay:\n{{essay}}\n\nAnalysis:\n{{analyze}}", lookup),
    Result.succeed(
      "Essay:\n     1: A first draft.\n\nAnalysis:\nthesis: Drafts are raw material.\nclaims:\n  - one\n  - two",
    ),
  );
});

test("renderTemplate -- follows a path into objects and arrays", () => {
  assertEquals(
    renderTemplate("{{analyze.thesis}} / {{analyze.claims.1}}", lookup),
    Result.succeed("Drafts are raw material. / two"),
  );
});

test("renderTemplate -- indents a value by the whitespace before its reference", () => {
  assertEquals(
    renderTemplate("Analysis:\n  {{analyze}}\nEnd", lookup),
    Result.succeed(
      "Analysis:\n  thesis: Drafts are raw material.\n  claims:\n    - one\n    - two\nEnd",
    ),
  );
});

test("renderTemplate -- leaves a value after text on its line unindented", () => {
  assertEquals(
    renderTemplate("Claims: {{analyze.claims}}", lookup),
    Result.succeed("Claims: - one\n- two"),
  );
});

test("renderTemplate -- renders values with the given function", () => {
  assertEquals(
    renderTemplate("{{analyze.claims}}", lookup, (value) => JSON.stringify(value)),
    Result.succeed('["one","two"]'),
  );
});

test("renderTemplate -- fails with every reference it can't fill", () => {
  assertEquals(
    messages(renderTemplate("{{summary}} {{analyze.audience}} {{essay.lines}} {{a b}}", lookup)),
    [
      '{{summary}}: nothing named "summary"',
      '{{analyze.audience}}: no field "audience"',
      '{{essay.lines}}: no field "lines"',
      "{{a b}}: not a name or a dotted path",
    ],
  );
});
