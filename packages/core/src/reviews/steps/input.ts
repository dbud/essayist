import { Effect, Schema } from "effect";

import { Files } from "#/files/service.ts";
import type { FileSnapshot } from "#/files/types.ts";
import { artifactType } from "#/flow/artifact.ts";
import { step } from "#/flow/step.ts";
import { ReviewPin } from "#/reviews/drive/pin.ts";

/**
 * An input reading the version under review, the subject of the run. `kind` names the node, its
 * artifact and the input in templates.
 */
export function subjectInput<const K extends string, D>({
  kind,
  schema,
  read,
}: {
  kind: K;
  schema: Schema.Codec<D, Schema.Json>;
  read: (version: FileSnapshot) => D;
}) {
  const writes = artifactType(kind, schema);
  return {
    kind,
    writes,
    step: step()({
      config: Schema.Struct({}),
      run: Effect.fn(kind)(function* (_, { artifact }) {
        const { fileId, versionId } = yield* ReviewPin;
        const version = yield* Files.use((files) => files.read(fileId, versionId));
        return [yield* artifact(writes, read(version))];
      }),
    }),
  };
}

/**
 * An input reading the records given to the run as refs, an item for each, in the order given.
 * The config of its node is the list of refs. `kind` names the node, its artifact and the input
 * in templates.
 */
export function refInput<const K extends string, Ref, Item, E extends Error, R>({
  kind,
  ref,
  item,
  read,
}: {
  kind: K;
  ref: Schema.Codec<Ref, Schema.Json>;
  item: Schema.Codec<Item, Schema.Json>;
  read: (ref: Ref) => Effect.Effect<Item, E, R>;
}) {
  const writes = artifactType(kind, Schema.Array(item));
  return {
    kind,
    writes,
    step: step()({
      config: Schema.Array(ref),
      run: Effect.fn(kind)(function* (refs, { artifact }) {
        return [yield* artifact(writes, yield* Effect.forEach(refs, read))];
      }),
    }),
  };
}
