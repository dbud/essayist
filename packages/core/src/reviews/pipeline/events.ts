import { Schema } from "effect";

import { CommitEvent } from "#/reviews/outputs/marks.ts";

import { CallEvent } from "./steps/call.ts";

export const ReviewNodeEvent = Schema.Union([...CallEvent.members, CommitEvent]);
export type ReviewNodeEvent = typeof ReviewNodeEvent.Type;
