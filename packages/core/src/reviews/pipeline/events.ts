import { Schema } from "effect";

import { CallEvent } from "./steps/call.ts";
import { AppliedEvent } from "./steps/mark.ts";

export const ReviewNodeEvent = Schema.Union([...CallEvent.members, AppliedEvent]);
export type ReviewNodeEvent = typeof ReviewNodeEvent.Type;
