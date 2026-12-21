import { type Anchor, resolveAnchors, type TrackedSpan } from "@essayist/core";
import { computed, createModel, type ReadonlySignal } from "@preact/signals";

import type { FileContents } from "./fileContents.ts";
import type { Reviewed } from "./reviewed.ts";
import { asyncComputed } from "./utils/asyncComputed.ts";
import { deepComputed } from "./utils/deepComputed.ts";

/** Anchors in the reviewed text, by span id. */
export type SpanAnchors = ReadonlyMap<string, Anchor>;

export interface Spans {
  /** The anchors of all sets, tracked in the live editor text, by span id. */
  byId: ReadonlySignal<ReadonlyMap<string, TrackedSpan>>;
}

const unmoved = (anchors: SpanAnchors): ReadonlyMap<string, TrackedSpan> =>
  new Map(
    Array.from(anchors, ([id, { offset, length }]) => [id, { offset, length, status: "found" }]),
  );

function spans(
  fileContents: FileContents,
  reviewed: ReadonlySignal<Pick<Reviewed, "text"> | null>,
  anchorSets: readonly ReadonlySignal<SpanAnchors>[],
): Spans {
  const anchors = computed(
    (): SpanAnchors => new Map(anchorSets.flatMap((anchorSet) => [...anchorSet.value])),
  );

  const live = computed(() => {
    const file = fileContents.current.value;
    return file === null || file.version.value === null ? null : file.markdown.value;
  });
  // The inputs of a resolution pass, while the live text differs from the reviewed text.
  const drift = computed(() => {
    const baseline = reviewed.value?.text ?? null;
    return baseline === null ||
      live.value === null ||
      live.value.text === baseline.text ||
      anchors.value.size === 0
      ? null
      : { anchors: anchors.value, baseline, live: live.value };
  });

  const { value: reanchored } = asyncComputed(
    () => drift.value,
    async (input) =>
      input === null ? null : resolveAnchors(input.anchors, input.baseline, input.live),
    { initial: null, skip: import.meta.env.SSR },
  );

  // While the texts differ, the last resolution stays until the debounced pass replaces it;
  // otherwise the anchors keep their offsets.
  const byId = deepComputed((): ReadonlyMap<string, TrackedSpan> => {
    if (drift.value !== null && reanchored.value !== null) return reanchored.value;
    return live.value === null ? new Map() : unmoved(anchors.value);
  });

  return { byId };
}

export const SpansModel = createModel(spans);
