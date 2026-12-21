import { IndexedText } from "@essayist/core";
import { computed, type ReadonlySignal } from "@preact/signals";

import type { FileReviewByKey } from "./fileReviewByKey.ts";
import type { MarkData } from "./marks.data.ts";

/** The latest review of the open version: the text it ran on and the marks it placed. */
export interface Reviewed {
  text: IndexedText;
  marks: readonly MarkData[];
}

export function createReviewed(reviews: FileReviewByKey): ReadonlySignal<Reviewed | null> {
  return computed(() => {
    const review = reviews.current.value?.latest.value ?? null;
    return review === null ? null : { text: new IndexedText(review.content), marks: review.marks };
  });
}
