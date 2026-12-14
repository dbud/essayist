import { Schema, Tuple } from "effect";

import { FlowEvent } from "#/flow/runner.ts";
import { CallEvent } from "#/reviews/pipeline/steps/call.ts";

export const TraceEvent = FlowEvent(CallEvent).mapMembers(
  Tuple.map(Schema.fieldsAssign({ seq: Schema.Int, at: Schema.Number })),
);
export type TraceEvent = typeof TraceEvent.Type;
