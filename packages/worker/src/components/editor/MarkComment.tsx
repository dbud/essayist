import { splitLineMentions, typeset } from "@essayist/core";
import { useMemo } from "preact/hooks";

import { glueWords } from "#/utils/words.ts";

/**
 * The comment of a mark, with curled quotes and its mentions of lines shown as `§N`. A mention
 * stays on the same line as the text glued to it.
 */
export function MarkComment({ comment }: { comment: string }) {
  const words = useMemo(() => glueWords(splitLineMentions(typeset(comment))), [comment]);
  return (
    <>
      {words.map((word, i) =>
        typeof word === "string" ? (
          word
        ) : (
          <span key={i} class="whitespace-nowrap">
            {word.map((part) =>
              typeof part === "string" ? (
                part
              ) : (
                <span class="text-accent underline">§{part.line}</span>
              ),
            )}
          </span>
        ),
      )}
    </>
  );
}
