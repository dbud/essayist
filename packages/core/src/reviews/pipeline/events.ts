import { Schema } from "effect";

import { CallEvent } from "./steps/call.ts";
import { CommitEvent } from "./steps/marks.ts";

export const ReviewNodeEvent = Schema.Union([...CallEvent.members, CommitEvent]);
export type ReviewNodeEvent = typeof ReviewNodeEvent.Type;
