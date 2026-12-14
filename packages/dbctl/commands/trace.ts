import { CommandError } from "@essayist/cli";
import { pluralize, type TraceEvent, TraceEvents, WorkspaceId } from "@essayist/core";
import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { pretty } from "#/utils/pretty.ts";

export const trace = Command.make(
  "trace",
  {
    wsId: Argument.String("wsId"),
    runId: Argument.String("runId"),
    summary: Flag.Boolean("summary").pipe(
      Flag.withDescription("Print one line per event instead of full JSON."),
      Flag.withDefault(false),
    ),
  },
  Effect.fn("trace")(function* ({ wsId, runId, summary }) {
    const events = yield* TraceEvents.use((traces) => traces.listEvents(runId));
    if (events.length === 0) {
      return yield* new CommandError({ message: `No trace for run ${runId} in workspace ${wsId}` });
    }
    for (const event of events) yield* Console.log(summary ? summarise(event) : pretty(event));
    // the count goes to stderr, so that piped output is only JSON
    yield* Console.error(`(${events.length} ${pluralize(events.length, "event", "events")})`);
  }),
).pipe(
  Command.withDescription(
    "Print the trace of a run, a JSON event per document, so it can be piped to jq.",
  ),
  Command.provideSync(WorkspaceId, ({ wsId }) => ({ wsId })),
);

/** One line describing an event, for reading a trace by eye. */
function summarise(event: TraceEvent): string {
  const inner = event.type === "custom" ? event.event : undefined;
  const detail = (() => {
    if (event.type === "node_end") {
      const { run } = event;
      if (run.status !== "completed") return run.status;
      return `completed ${run.artifacts.map(({ type }) => type).join(",")}`;
    }
    if (!inner) return "";
    switch (inner.type) {
      case "model_call":
        return `${inner.call.model} ${inner.call.durationMs}ms`;
      case "prompt":
        return `system=${inner.system.length} len=${inner.prompt.length}`;
      case "reasoning":
        return `len=${inner.text.length}`;
      case "invalid_reply":
        return `error=${inner.error.slice(0, 60)}`;
      default:
        return "";
    }
  })();
  return [
    String(event.seq).padStart(3, " "),
    inner?.type ?? event.type,
    "nodeId" in event ? event.nodeId : "",
    detail,
  ]
    .filter(Boolean)
    .join("\t");
}
