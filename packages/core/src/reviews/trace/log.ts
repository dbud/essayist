import { unreachable } from "@std/assert";
import { Effect } from "effect";

import type { ReviewNodeEvent } from "#/reviews/pipeline/events.ts";

import type { TraceEvent } from "./types.ts";

/**
 * Logs a trace event. Failures and model calls are logged at info, since a prod run without a trace
 * is the only record of them. Text from the essay or the model is logged at debug only: Sentry
 * attaches the recent log lines to an error, and prod logs at info.
 */
export function logTraceEvent(event: TraceEvent): Effect.Effect<void> {
  switch (event.type) {
    case "node_start":
      return Effect.logInfo("node_start", { node: event.nodeId });
    case "node_end":
      if (event.run.status === "failed") {
        return Effect.logError("node_end", {
          node: event.nodeId,
          error: event.run.error,
        });
      } else if (event.run.status === "blocked") {
        return Effect.logInfo("node_end", {
          node: event.nodeId,
          reason: event.run.reason,
        });
      } else if (event.run.status === "skipped") {
        return Effect.logInfo("node_end", {
          node: event.nodeId,
          durationMs: event.run.completedAt - event.run.startedAt,
          reason: event.run.reason,
        });
      } else {
        const { nodeId, run } = event;
        return Effect.gen(function* () {
          yield* Effect.logInfo("node_end", {
            node: nodeId,
            durationMs: run.completedAt - run.startedAt,
            artifacts: run.artifacts.length,
          });
          // Serialized: the dev console bridge truncates nested annotation objects.
          const artifacts = JSON.stringify(run.artifacts);
          yield* Effect.logDebug("node_end", { node: nodeId, artifacts });
        });
      }
    case "custom":
      return logCustom(event.nodeId, event.event);
    default:
      unreachable("logTraceEvent: unknown trace event type");
  }
}

function logCustom(nodeId: string, event: ReviewNodeEvent): Effect.Effect<void> {
  switch (event.type) {
    case "model_call": {
      const { model, durationMs } = event.call;
      return Effect.gen(function* () {
        yield* Effect.logInfo("model_call", {
          node: nodeId,
          model,
          durationMs,
        });
        yield* Effect.logDebug("model_call", {
          node: nodeId,
          call: event.call,
        });
      });
    }
    case "prompt":
      return Effect.logDebug("prompt", {
        node: nodeId,
        system: event.system,
        prompt: event.prompt,
      });
    case "reasoning":
      return Effect.logDebug("reasoning", {
        node: nodeId,
        text: event.text,
      });
    case "repair":
      return Effect.gen(function* () {
        // the error can quote the reply, and so the essay
        yield* Effect.logInfo("repair", { node: nodeId });
        yield* Effect.logDebug("repair", { node: nodeId, error: event.error, raw: event.raw });
      });
    case "retry":
      return Effect.logInfo("retry", {
        node: nodeId,
        attempt: event.attempt,
        error: event.error,
      });
    case "commit":
      return Effect.logDebug("commit", {
        node: nodeId,
        placed: event.placed.length,
        rejected: event.rejected.length,
      });
    default:
      unreachable("logCustom: unknown node event type");
  }
}
