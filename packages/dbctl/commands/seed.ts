import {
  demoFiles,
  ensureUser,
  ensureWorkspace,
  Files,
  seedDefaultConfig,
  seedDemoFiles,
  WorkspaceId,
  Workspaces,
} from "@essayist/core";
import { Config, Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

// a file that names its workspace in its path and text, to tell workspaces apart on screen
const notesPath = (wsName: string): string => {
  const slug =
    wsName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "workspace";
  return `notes-${slug}.md`;
};

const notesContent = (wsName: string): string =>
  `# Notes from ${wsName}

This workspace is ${wsName}. This file exists only in ${wsName}, and its
content names ${wsName} several times, so whatever page is showing it is
showing a file that belongs to this workspace.

If this heading does not match the workspace you think you opened, the
navigation sent you somewhere else than you asked for.
`;

const DEMO_EMAIL = "demo@example.com";

export const seed = Command.make(
  "seed",
  {
    email: Flag.String("email").pipe(
      Flag.withDescription("User email; DEV_USER_EMAIL from .env, else the demo user."),
      Flag.withFallbackConfig(Config.String("DEV_USER_EMAIL").pipe(Config.withDefault(DEMO_EMAIL))),
    ),
    name: Flag.String("name").pipe(
      Flag.withDescription("Display name for a new user; sign-in replaces it."),
      Flag.optional,
    ),
    wsName: Flag.String("ws-name").pipe(
      Flag.withDescription("Demo workspace name."),
      Flag.withDefault("Demo"),
    ),
  },
  Effect.fn("seed")(function* ({ email, name, wsName }) {
    const config = (yield* seedDefaultConfig) ? "the default review config" : null;

    // a new user is a site admin, so the demo can also show the admin pages
    const { user, created } = yield* ensureUser({
      email,
      name: Option.getOrElse(name, () => (email === DEMO_EMAIL ? "Demo User" : undefined)),
    });
    if (created) {
      yield* Workspaces.use((workspaces) => workspaces.setUserRole(user.id, "admin"));
    }
    const workspace = yield* ensureWorkspace(wsName, user.id);
    const files = yield* seedFiles(wsName).pipe(
      Effect.provideService(WorkspaceId, { wsId: workspace.id }),
    );

    const seeded = [config, ...files].filter((item) => item !== null);
    yield* Console.log(
      `user '${user.id}' (${user.email}), workspace '${workspace.id}' (${workspace.name})` +
        (seeded.length > 0 ? `; seeded ${seeded.join(", ")}` : "; nothing to seed"),
    );
  }),
).pipe(
  Command.withDescription(
    "Seed the default review config into an empty store, and a demo workspace for a user.",
  ),
);

/** Adds the demo essay and the notes. Returns the name of each, or null if it was there already. */
const seedFiles = Effect.fn("seedFiles")(function* (wsName: string) {
  const store = yield* Files;
  const paths = new Set((yield* store.listFiles()).map(({ file }) => file.path));
  const essay = Object.keys(demoFiles).some((path) => paths.has(path))
    ? null
    : "the essay and its review";
  if (essay !== null) yield* seedDemoFiles();
  const notesFile = notesPath(wsName);
  const notes = paths.has(notesFile) ? null : notesFile;
  if (notes !== null) yield* store.createAt(notes, notesContent(wsName));
  return [essay, notes];
});
