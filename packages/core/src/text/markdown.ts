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
