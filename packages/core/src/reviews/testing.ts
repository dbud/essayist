/** Fixtures for tests of the review layers: a database, a workspace, and files under review. */

import { Context, Effect, Layer, Option } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { Category } from "#/config/types.ts";
import { type CoreServices, layerCoreD1 } from "#/d1/layer.ts";
import { layerSqlite, openSqlite } from "#/d1/sqlite.ts";
import { testLayerD1 } from "#/d1/testing.ts";
import { Files } from "#/files/service.ts";
import { Workspaces } from "#/workspace/service.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { ReviewRuns } from "./service.ts";
import { NOTHING_TO_RUN, type RunResult } from "./types.ts";

/** Seeded in every test database, for marks with a category. */
export const GRAMMAR = new Category({
  id: "grammar",
  label: "grammar",
  description: Option.none(),
  severity: Option.none(),
  color: Option.none(),
});

const seedCategory = ReviewConfig.use((config) => config.saveCategory(GRAMMAR));

/** Create a workspace with an owner, and return its id. */
export const newWorkspace = (name = "Essays") =>
  Effect.gen(function* () {
    const workspaces = yield* Workspaces;
    const owner = yield* Effect.orDie(workspaces.createUser({ email: `${name}@example.com` }));
    const workspace = yield* Effect.orDie(workspaces.createWorkspace(name, owner.id));
    return workspace.id;
  });

/** The second workspace of `layerTestWorkspace`. */
export class OtherWorkspace extends Context.Service<OtherWorkspace, { wsId: string }>()(
  "@essayist/core/reviews/testing/OtherWorkspace",
) {}

const workspaceNamed = (name: string) => Effect.map(newWorkspace(name), (wsId) => ({ wsId }));

/** Core over a new database with two workspaces: the current one and `OtherWorkspace`. */
export const layerTestWorkspace = Layer.mergeAll(
  Layer.effectDiscard(seedCategory),
  Layer.effect(WorkspaceId, workspaceNamed("Essays")),
  Layer.effect(OtherWorkspace, workspaceNamed("Other")),
).pipe(Layer.provideMerge(testLayerD1(layerCoreD1)));

/** Runs a part of a test in `OtherWorkspace`. */
export const inOtherWorkspace = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  OtherWorkspace.use((other) => Effect.provideService(effect, WorkspaceId, other));

/** Runs a program over `layerTestWorkspace`, with `inOtherWorkspace` as its argument. */
export function runInWorkspace<A, E>(
  program: (
    other: typeof inOtherWorkspace,
  ) => Effect.Effect<A, E, CoreServices | WorkspaceId | OtherWorkspace>,
): Promise<A> {
  return Effect.runPromise(Effect.provide(program(inOtherWorkspace), layerTestWorkspace));
}

export const summaryOf = (summary: string): RunResult => ({ type: "summary", data: { summary } });

/** A file with a running review of its first version. */
export const reviewedFile = (content = "hello world", path = "essay.md") =>
  Effect.gen(function* () {
    const { file, version } = yield* Effect.orDie(
      Files.use((files) => files.createAt(path, content)),
    );
    const run = yield* Effect.orDie(
      ReviewRuns.use((runs) =>
        runs.createRun({
          fileId: file.id,
          versionId: version.id,
          reviewPassId: "essay-review",
          compiled: NOTHING_TO_RUN,
        }),
      ),
    );
    return { file, version, run };
  });

/**
 * A database with a workspace, for a test that runs several programs against it. The `d1` and `env`
 * layers read and write the same database each time they are provided.
 */
export async function openReviewDatabase() {
  const db = openSqlite(":memory:");
  const d1 = layerSqlite(db);
  const env = Layer.provide(layerCoreD1, d1);
  const wsId = await Effect.runPromise(
    Effect.provide(Effect.andThen(seedCategory, newWorkspace()), env),
  );
  return { db, d1, env, wsId };
}
