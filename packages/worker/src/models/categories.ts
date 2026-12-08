import { computed, createModel, signal } from "@preact/signals";

import type { CategoriesData, CategoryData } from "./categories.data.ts";
import type { MarkData } from "./marks.data.ts";

export const CategoriesModel = createModel((data: CategoriesData) => {
  const list = signal<readonly CategoryData[]>(data);
  const byLabel = computed(() => new Map(list.value.map((category) => [category.label, category])));

  /** The category with the label of the mark; none when no category has it. */
  function categoryOf(mark: Pick<MarkData, "label">): CategoryData | undefined {
    return byLabel.value.get(mark.label);
  }

  return { list, categoryOf };
});

export type Categories = InstanceType<typeof CategoriesModel>;
