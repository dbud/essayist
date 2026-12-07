import type { ReviewPassData } from "#/models/admin.data.ts";
import type { CategoryData } from "#/models/categories.data.ts";

export type DialogRequest =
  | { kind: "category"; entity?: CategoryData }
  | { kind: "pass"; entity?: ReviewPassData }
  | { kind: "unit"; pass: ReviewPassData; unitId?: string };
