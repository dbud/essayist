import { Files, pluralize, ReviewRuns, WorkspaceId } from "@essayist/core";
import { Console, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";

export const wipeRuns = Command.make(
  "wipe-runs",
  {
    wsId: Argument.String("wsId"),
    path: Argument.String("path"),
    versionId: Flag.String("version-id").pipe(
      Flag.withDescription("Only the runs on this version."),
      Flag.optional,
    ),
  },
  Effect.fn("wipe-runs")(function* ({ path, versionId }) {
    const file = yield* Files.use((files) => files.getFileAt(path));
    const deleted = yield* ReviewRuns.use((runs) =>
      runs.deleteRuns(file.id, Option.getOrUndefined(versionId)),
    );
    yield* Console.log(`deleted ${deleted} ${pluralize(deleted, "run", "runs")}`);
  }),
).pipe(
  Command.withDescription("Delete the review runs of a file, with their traces and marks."),
  Command.provideSync(WorkspaceId, ({ wsId }) => ({ wsId })),
);
