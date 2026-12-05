import { assert } from "@std/assert";

import type { Artifact, Artifacts, ArtifactType, StepTypes } from "./types.ts";

/** The input view handed to a node. Type-scoped reads trust artifact
 * data to match the vocabulary's declared data types. */
export function view<T extends StepTypes>(inputs: readonly Artifact<T>[]): Artifacts<T> {
  const matching = <N extends ArtifactType<T>>(type: N): Artifact<T, N>[] =>
    inputs.filter((artifact): artifact is Artifact<T, N> => artifact.type === type);
  return {
    all: inputs,
    allOf: matching,
    of: <N extends ArtifactType<T>>(type: N): T["artifacts"][N][] =>
      matching(type).map((artifact) => artifact.data),
    one: <N extends ArtifactType<T>>(type: N): T["artifacts"][N] => {
      const matches = matching(type);
      assert(
        matches.length === 1,
        `expected exactly one "${type}" artifact, got ${matches.length}`,
      );
      return matches[0].data;
    },
  };
}
