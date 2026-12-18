/**
 * Spaces, opening brackets, dashes and opening quotes: a quote mark after them opens a quotation.
 */
const OPENING_CONTEXT = /[\s\p{Ps}\p{Pd}\p{Pi}]/u;

const RULES: readonly ((text: string) => string)[] = [curlQuotes];

/**
 * Applies the typographic rules in order. Meant for text from the model, never for the essay of
 * the writer.
 */
export function typeset(text: string): string {
  return RULES.reduce((current, rule) => rule(current), text);
}

/**
 * `’` is both the apostrophe and the closing single quote, so the only decision for each straight
 * quote is whether it opens a quotation: at the start of the text or after `OPENING_CONTEXT`. The
 * character before each mark is taken from the output, so after another quote mark it is the curled
 * form of that mark.
 */
function curlQuotes(text: string): string {
  let curled = "";
  for (const char of text) {
    if (char !== "'" && char !== '"') {
      curled += char;
      continue;
    }
    const before = curled.at(-1);
    const opens = before === undefined || OPENING_CONTEXT.test(before);
    if (char === "'") curled += opens ? "‘" : "’";
    else curled += opens ? "“" : "”";
  }
  return curled;
}
