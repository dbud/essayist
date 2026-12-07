export type TextPart = string | string[] | false | undefined;

/**
 * Join blocks on blank lines, dropping empty blocks. Use for paragraph-level composition.
 */
export function joinBlocks(...parts: TextPart[]): string {
  return parts
    .flat()
    .filter((part) => typeof part === "string" && part.length > 0)
    .join("\n\n");
}

/**
 * Join lines, dropping undelivered parts but keeping empty strings, which act as blank separator
 * lines.
 */
export function joinLines(...parts: TextPart[]): string {
  return parts
    .flat()
    .filter((part) => typeof part === "string")
    .join("\n");
}

/** A `##` header line. */
export function section(header: string): string {
  return `## ${header}`;
}
