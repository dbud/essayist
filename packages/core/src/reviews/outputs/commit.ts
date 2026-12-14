import { Effect, type Schema } from "effect";

import type { ArtifactType } from "#/flow/artifact.ts";
import { skip, type Step, step } from "#/flow/step.ts";

/** The node after each model call of a committing step, and the artifacts between the call and
 * the node. */
export interface Commit<K extends string = string, C = unknown, R = unknown> {
  /** Kind of the node, and the key of `step` in the registry of steps. */
  readonly kind: K;
  /** Its config is the extra fields of the step. */
  readonly step: Step<C, never, R>;
  /** Written by the model call, in the schema of the model output, and read by the commit node. */
  readonly proposed: ArtifactType;
  /** Written by the commit node. The step passes them on as its output. */
  readonly accepted: ArtifactType;
  /** Written by the commit node, for the repair round. */
  readonly rejected: ArtifactType;
}

/**
 * Builds a commit. Its node reads the proposals of its input, commits them with `apply`, and writes
 * the accepted and the rejected items, even when there are none. The node skips when the call
 * before it proposed nothing.
 */
export function commit<const K extends string, C, Proposed, Accepted, Rejected, E extends Error, R>(
  {
    kind,
    config,
    proposed,
    accepted,
    rejected,
  }: {
    readonly kind: K;
    readonly config: Schema.Codec<C, Schema.Json>;
    readonly proposed: ArtifactType<Proposed>;
    readonly accepted: ArtifactType<Accepted>;
    readonly rejected: ArtifactType<Rejected>;
  },
  apply: (
    proposals: readonly Proposed[],
    config: C,
  ) => Effect.Effect<{ readonly accepted: Accepted; readonly rejected: Rejected }, E, R>,
): Commit<K, C, R> {
  return {
    kind,
    proposed,
    accepted,
    rejected,
    step: step()({
      config,
      run: Effect.fn(kind)(function* (decoded, { inputs, artifact }) {
        const proposals = yield* Effect.fromResult(inputs.of(proposed));
        if (proposals.length === 0) return skip("nothing proposed");
        const committed = yield* apply(proposals, decoded);
        return [
          yield* artifact(accepted, committed.accepted),
          yield* artifact(rejected, committed.rejected),
        ];
      }),
    }),
  };
}
