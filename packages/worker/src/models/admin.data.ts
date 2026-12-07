import { ReviewPass } from "@essayist/core";
import { Schema } from "effect";

import { CategoryData } from "./categories.data.ts";

export const ReviewPassData = ReviewPass.json;
export type ReviewPassData = typeof ReviewPassData.Encoded;

export const AdminConfigData = Schema.Struct({
  categories: Schema.Array(CategoryData),
  reviewPasses: Schema.Array(ReviewPassData),
  activeReviewPassId: Schema.OptionFromOptionalKey(Schema.String),
});

export type AdminConfigData = typeof AdminConfigData.Encoded;
