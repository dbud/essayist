export interface LineMention {
  readonly line: number;
}

const LINE_WORD = /\bline(?<plural>s)?\s+(?=[1-9])/giu;
const NUMBER = /[1-9]\d*(?![\p{L}\p{N}])/uy;
const SEPARATOR = /(?:,\s*(?:(?:and|or)\s+)?|\s+(?:and|or|to)\s+|\s*\p{Pd}\s*)(?=[1-9])/iuy;

/**
 * Splits `text` into strings and mentions of lines. A mention is "line" with a number, or "lines"
 * with numbers joined by commas, "and", "or", "to", a hyphen or a dash. Matching ignores case. The
 * words "line" and "lines" are dropped, and the separators between the numbers stay as strings. The
 * result has no empty strings and no two strings in a row.
 */
export function splitLineMentions(text: string): readonly (string | LineMention)[] {
  const parts: (string | LineMention)[] = [];
  const pushText = (piece: string) => {
    if (piece !== "") parts.push(piece);
  };

  let done = 0;
  for (const word of text.matchAll(LINE_WORD)) {
    const first = matchAt(NUMBER, text, word.index + word[0].length);
    if (first === null) continue;
    pushText(text.slice(done, word.index));
    parts.push({ line: Number(first[0]) });
    done = first.index + first[0].length;
    if (word.groups?.plural === undefined) continue;
    for (;;) {
      const separator = matchAt(SEPARATOR, text, done);
      const next = separator && matchAt(NUMBER, text, separator.index + separator[0].length);
      if (!separator || !next) break;
      parts.push(separator[0], { line: Number(next[0]) });
      done = next.index + next[0].length;
    }
  }
  pushText(text.slice(done));
  return parts;
}

function matchAt(sticky: RegExp, text: string, at: number): RegExpExecArray | null {
  sticky.lastIndex = at;
  return sticky.exec(text);
}
