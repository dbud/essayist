export type Word<T> = readonly (string | T)[];

const BREAKABLE_SPACE = /[ \t\r\n]/;

/**
 * Groups each item of `parts` with the text on either side of it, up to the nearest breakable
 * space, into a word, for rendering as a single unbreakable unit. Breakable spaces are spaces, tabs
 * and line breaks; a no-break space stays inside the word. Items with no breakable space between
 * them share a word. The result has no empty strings and no two strings in a row, at the top or
 * inside a word.
 */
export function glueWords<T extends object>(
  parts: readonly (string | T)[],
): readonly (string | Word<T>)[] {
  const glued: (string | Word<T>)[] = [];
  let word: (string | T)[] | null = null;

  /**
   * Starts a word with the end of the last string of `glued`, back to its last breakable space, and
   * removes that end from `glued`.
   */
  const startWord = (): (string | T)[] => {
    const before = glued.at(-1);
    if (typeof before !== "string") return [];
    const start = afterLastSpace(before);
    if (start === before.length) return [];
    if (start === 0) glued.pop();
    else glued[glued.length - 1] = before.slice(0, start);
    return [before.slice(start)];
  };

  for (const part of parts) {
    if (typeof part !== "string") {
      word ??= startWord();
      word.push(part);
      continue;
    }
    if (word === null) {
      appendText(glued, part);
      continue;
    }
    const space = part.search(BREAKABLE_SPACE);
    if (space === -1) {
      appendText(word, part);
      continue;
    }
    appendText(word, part.slice(0, space));
    glued.push(word);
    word = null;
    appendText(glued, part.slice(space));
  }
  if (word !== null) glued.push(word);
  return glued;
}

/** Appends a non-empty `text` to `list`, joined to the string at its end if there is one. */
function appendText(list: (string | object)[], text: string) {
  if (text === "") return;
  const last = list.at(-1);
  if (typeof last === "string") list[list.length - 1] = last + text;
  else list.push(text);
}

/** The index after the last breakable space of `text`, or 0 without one. */
function afterLastSpace(text: string): number {
  let at = text.length;
  while (at > 0 && !BREAKABLE_SPACE.test(text[at - 1])) at--;
  return at;
}
