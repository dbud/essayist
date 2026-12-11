/** Fixtures for tests: a database with two workspaces, and files under review. */

import { Context, Effect, ErrorReporter, Layer, Option, References } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { Category } from "#/config/types.ts";
import { layerCoreD1 } from "#/d1/layer.ts";
import { testLayerD1 } from "#/d1/testing.ts";
import { Files } from "#/files/service.ts";
import { Workspaces } from "#/workspace/service.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { ReviewRuns } from "./service.ts";
import { type CompiledPass, NOTHING_TO_RUN, type RunResult } from "./types.ts";

/** The only category in the config of `layerTestWorkspace`. */
export const GRAMMAR = new Category({
  id: "grammar",
  label: "grammar",
  description: Option.none(),
  severity: Option.none(),
  color: Option.none(),
});

const seedCategory = ReviewConfig.use((config) => config.saveCategory(GRAMMAR));

/** Creates a workspace with an owner, as a value for `WorkspaceId`. */
const workspaceNamed = Effect.fn("workspaceNamed")(function* (name: string) {
  const workspaces = yield* Workspaces;
  const owner = yield* Effect.orDie(workspaces.createUser({ email: `${name}@example.com` }));
  const workspace = yield* Effect.orDie(workspaces.createWorkspace(name, owner.id));
  return { wsId: workspace.id };
});

/** The second workspace of `layerTestWorkspace`. */
export class OtherWorkspace extends Context.Service<OtherWorkspace, { wsId: string }>()(
  "@essayist/core/reviews/testing/OtherWorkspace",
) {}

/** The core services over a new database, in a new workspace, with `OtherWorkspace` beside it. */
export const layerTestWorkspace = Layer.mergeAll(
  Layer.effectDiscard(seedCategory),
  Layer.effect(WorkspaceId, workspaceNamed("Essays")),
  Layer.effect(OtherWorkspace, workspaceNamed("Other")),
).pipe(Layer.provideMerge(testLayerD1(layerCoreD1)));

/** Runs `effect` in `OtherWorkspace`. */
export const inOtherWorkspace = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  OtherWorkspace.use((other) => Effect.provideService(effect, WorkspaceId, other));

export const summaryOf = (summary: string): RunResult => ({ type: "summary", data: { summary } });

/** A file with a running review of its first version. */
export const reviewedFile = Effect.fn("reviewedFile")(function* (
  content = "hello world",
  path = "essay.md",
  compiled: CompiledPass = NOTHING_TO_RUN,
) {
  const { file, version } = yield* Effect.orDie(
    Files.use((files) => files.createAt(path, content)),
  );
  const run = yield* Effect.orDie(
    ReviewRuns.use((runs) =>
      runs.createRun({
        fileId: file.id,
        versionId: version.id,
        reviewPassId: "essay-review",
        compiled,
      }),
    ),
  );
  return { file, version, run };
});

/** Collects the reported errors in `reports`, as their messages and log annotations. */
export const collectReports = () => {
  const reports: [message: string, annotations: Readonly<Record<string, unknown>>][] = [];
  const reporter = ErrorReporter.make(({ error, fiber }) => {
    reports.push([error.message, fiber.getRef(References.CurrentLogAnnotations)]);
  });
  return { reports, layer: ErrorReporter.layer([reporter]) };
};
