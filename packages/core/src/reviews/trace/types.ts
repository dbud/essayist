import { Schema, Tuple } from "effect";

import { FlowEvent } from "#/flow/runner.ts";
import { ReviewNodeEvent } from "#/reviews/pipeline/events.ts";

export const TraceEvent = FlowEvent(ReviewNodeEvent).mapMembers(
  Tuple.map(Schema.fieldsAssign({ seq: Schema.Int, at: Schema.Number })),
);
export type TraceEvent = typeof TraceEvent.Type;
