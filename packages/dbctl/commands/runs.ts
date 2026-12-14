import { Files, pluralize, ReviewRun, ReviewRuns, WorkspaceId } from "@essayist/core";
import { Console, Effect, Option, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { pretty } from "#/utils/pretty.ts";

const encodeRun = Schema.encodeSync(ReviewRun.json);

export const runs = Command.make(
  "runs",
  {
    wsId: Argument.String("wsId"),
    path: Flag.String("path").pipe(
      Flag.withDescription("Only the runs of the file at this path."),
      Flag.optional,
    ),
  },
  Effect.fn("runs")(function* ({ path }) {
    const file = Option.isSome(path)
      ? yield* Files.use((files) => files.getFileAt(path.value))
      : undefined;
    const list = yield* ReviewRuns.use((store) => store.listRuns(file?.id));
    for (const run of list) yield* Console.log(pretty(encodeRun(run)));
    // the count goes to stderr, so that piped output is only JSON
    yield* Console.error(`(${list.length} ${pluralize(list.length, "run", "runs")})`);
  }),
).pipe(
  Command.withDescription("List review runs for a workspace, newest first."),
  Command.provideSync(WorkspaceId, ({ wsId }) => ({ wsId })),
);
