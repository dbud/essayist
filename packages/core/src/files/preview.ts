import { Schema } from "effect";

export const FilePreview = Schema.Struct({
  /** The first line if it is a heading, else null. */
  title: Schema.NullOr(Schema.String),
  /** Plain text, with a newline between blocks. */
  opening: Schema.String,
});
export type FilePreview = typeof FilePreview.Type;

const TITLE_CHARS = 150;
const OPENING_CHARS = 300;

const HEADING = /^#{1,6}\s+/;
const BLOCK_MARKER = /^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/;
const LINK = /!?\[([^\]]*)\]\([^)]*\)/g;
const INLINE_MARKER = /\*\*|__|~~|[*_`]/g;

function plain(line: string): string {
  return line.replace(BLOCK_MARKER, "").replace(LINK, "$1").replace(INLINE_MARKER, "").trim();
}

/** `head` is the start of a Markdown document, and can end in the middle of a line. */
export function previewOf(head: string): FilePreview {
  const [first = "", ...rest] = head.trim().split("\n");
  const titled = HEADING.test(first);
  const blocks = (titled ? rest : [first, ...rest])
    .join("\n")
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").map(plain).filter(Boolean).join(" "))
    .filter(Boolean);
  return {
    title: titled ? plain(first).slice(0, TITLE_CHARS) : null,
    opening: blocks.join("\n").slice(0, OPENING_CHARS),
  };
}
