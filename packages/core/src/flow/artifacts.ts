import { Option, Result, Schema } from "effect";

import { asMessage } from "#/errors.ts";

import type { Artifact, ArtifactType } from "./artifact.ts";

export class ArtifactDecodeError extends Schema.TaggedError<ArtifactDecodeError>()(
  "ArtifactDecodeError",
  {
    type: Schema.String,
    producedBy: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message() {
    return `artifact "${this.type}" from "${this.producedBy}": ${asMessage(this.cause)}`;
  }
}

export class ArtifactCountError extends Schema.TaggedError<ArtifactCountError>()(
  "ArtifactCountError",
  { type: Schema.String, count: Schema.Number },
) {
  override get message() {
    return `artifact "${this.type}": expected 1, got ${this.count}`;
  }
}

/** A list of artifacts, read by producer and by type. */
export interface Artifacts {
  readonly all: readonly Artifact[];
  /** Output by the node `nodeId`. */
  from(nodeId: string): Artifacts;
  /** Of the type `type`, not decoded. */
  withType(type: string): Artifacts;
  /** The data of a single artifact. Several give a list of their data, flattened when each holds a
   * list. None without artifacts. */
  data(): Option.Option<Schema.Json>;
  of<D>(artifactType: ArtifactType<D>): Result.Result<D[], ArtifactDecodeError>;
  /** Fails on none or several. */
  one<D>(artifactType: ArtifactType<D>): Result.Result<D, ArtifactDecodeError | ArtifactCountError>;
}

export function artifactsOf(artifacts: readonly Artifact[]): Artifacts {
  const where = (keep: (artifact: Artifact) => boolean) => artifactsOf(artifacts.filter(keep));
  const withType = (type: string) => where((artifact) => artifact.type === type);
  const of = <D>({ type, schema }: ArtifactType<D>) =>
    Result.all(
      withType(type).all.map(({ data, producedBy }) =>
        Schema.decodeUnknownResult(schema)(data).pipe(
          Result.mapError((cause) => new ArtifactDecodeError({ type, producedBy, cause })),
        ),
      ),
    );
  const one = <D>(artifactType: ArtifactType<D>) =>
    Result.flatMap(of(artifactType), (data) =>
      data.length === 1
        ? Result.succeed(data[0])
        : Result.fail(new ArtifactCountError({ type: artifactType.type, count: data.length })),
    );
  return {
    all: artifacts,
    from: (nodeId) => where((artifact) => artifact.producedBy === nodeId),
    withType,
    data: () => {
      if (artifacts.length === 0) return Option.none();
      if (artifacts.length === 1) return Option.some(artifacts[0].data);
      const all = artifacts.map((artifact) => artifact.data);
      return Option.some(all.every(Array.isArray) ? all.flat() : all);
    },
    of,
    one,
  };
}
