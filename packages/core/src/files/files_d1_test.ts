import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { Effect, Layer, Option, Result } from "effect";
import { test } from "vitest";

import { testLayerD1 } from "#/d1/testing.ts";
import { Workspaces } from "#/workspace/service.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";
import { layerWorkspacesD1 } from "#/workspace/workspaces_d1.ts";

import { layerFilesD1 } from "./files_d1.ts";
import { Files } from "./service.ts";
import {
  DraftStaleError,
  FileExistsError,
  FileMissingError,
  FilePathError,
  FileTooLargeError,
  MAX_DOCUMENT_BYTES,
} from "./types.ts";

const layer = testLayerD1(Layer.mergeAll(layerFilesD1, layerWorkspacesD1));

/**
 * Run a test program in a fresh workspace; `other` runs a program in a second one, and `ownerId` is
 * the user who owns both.
 */
const run = <A, E>(
  program: (
    other: <B, F>(effect: Effect.Effect<B, F, Files | WorkspaceId>) => Effect.Effect<B, F, Files>,
    ownerId: string,
  ) => Effect.Effect<A, E, Files | WorkspaceId>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const workspaces = yield* Workspaces;
      const owner = yield* workspaces.createUser({ email: "owner@example.com" });
      const workspace = yield* workspaces.createWorkspace("Essays", owner.id);
      const second = yield* workspaces.createWorkspace("Other", owner.id);
      const other = <B, F>(effect: Effect.Effect<B, F, Files | WorkspaceId>) =>
        Effect.provideService(effect, WorkspaceId, { wsId: second.id });
      return yield* Effect.provideService(program(other, owner.id), WorkspaceId, {
        wsId: workspace.id,
      });
    }).pipe(Effect.provide(layer)),
  );

const failure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.result(effect).pipe(
    Effect.map((outcome) => (Result.isFailure(outcome) ? outcome.failure : undefined)),
  );

test("Files -- create, find by path and id, list and read", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "first draft");
      assertEquals(version.seq, 1);
      assertEquals((yield* files.fileAt("essay.md")).id, file.id);
      assertEquals((yield* files.file(file.id)).path, "essay.md");

      yield* files.createAt("notes/a.md", "a");
      const listed = yield* files.list();
      assertEquals(
        listed.map((entry) => entry.file.path),
        ["essay.md", "notes/a.md"],
      );

      const snapshot = yield* files.read(file.id);
      assertEquals(snapshot.content, "first draft");
      assertEquals(snapshot.id, version.id);
    }),
  );
});

test("Files -- a taken path cannot be created again", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      yield* files.createAt("essay.md", "one");
      assertInstanceOf(yield* failure(files.createAt("essay.md", "two")), FileExistsError);
    }),
  );
});

test("Files -- a removed file reads as missing and frees its path", async () => {
  await run((other, ownerId) =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file } = yield* files.createAt("essay.md", "one");
      yield* files.createAt("notes.md", "two");
      assertInstanceOf(yield* failure(other(files.remove(file.id, ownerId))), FileMissingError);
      yield* files.remove(file.id, ownerId);

      assertInstanceOf(yield* failure(files.file(file.id)), FileMissingError);
      assertInstanceOf(yield* failure(files.fileAt("essay.md")), FileMissingError);
      assertInstanceOf(yield* failure(files.read(file.id)), FileMissingError);
      assertInstanceOf(yield* failure(files.versions(file.id)), FileMissingError);
      assertEquals(
        (yield* files.list()).map((entry) => entry.file.path),
        ["notes.md"],
      );
      assertInstanceOf(yield* failure(files.remove(file.id, ownerId)), FileMissingError);

      const { file: again } = yield* files.createAt("essay.md", "fresh");
      assert(again.id !== file.id);
      assertEquals((yield* files.read(again.id)).content, "fresh");
    }),
  );
});

test("Files -- a renamed file keeps its id and versions at the new path", async () => {
  await run((other, ownerId) =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      const removed = yield* files.createAt("old.md", "gone");
      yield* files.remove(removed.file.id, ownerId);
      yield* files.createAt("notes.md", "two");

      const moved = yield* files.rename(file.id, "drafts/essay.md");
      assertEquals([moved.id, moved.path], [file.id, "drafts/essay.md"]);
      assertEquals((yield* files.fileAt("drafts/essay.md")).id, file.id);
      assertInstanceOf(yield* failure(files.fileAt("essay.md")), FileMissingError);
      assertEquals((yield* files.read(file.id)).id, version.id);
      assertEquals((yield* files.rename(file.id, "drafts/essay.md")).path, "drafts/essay.md");

      assertInstanceOf(yield* failure(files.rename(file.id, "notes.md")), FileExistsError);
      assertEquals((yield* files.rename(file.id, "old.md")).path, "old.md");
      assertInstanceOf(yield* failure(files.rename(file.id, "a/../b.md")), FilePathError);
      assertInstanceOf(yield* failure(files.rename("nope", "x.md")), FileMissingError);
      assertInstanceOf(yield* failure(other(files.rename(file.id, "x.md"))), FileMissingError);
    }),
  );
});

test("Files -- a path with an empty, . or .. segment is refused", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      for (const path of ["", "/essay.md", "notes/", "a//b.md", "./a.md", "notes/../a.md", ".."]) {
        assertInstanceOf(yield* failure(files.createAt(path, "text")), FilePathError);
        assertInstanceOf(yield* failure(files.writeAt(path, "text")), FilePathError);
      }
      // a dot inside a name is fine
      yield* files.createAt("notes/.hidden.md", "text");
      yield* files.writeAt("a..b.md", "text");
    }),
  );
});

test("Files -- a file created with an id keeps it", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file } = yield* files.createAt("essay.md", "one", "chosen-id");
      assertEquals(file.id, "chosen-id");
      assertEquals((yield* files.file("chosen-id")).path, "essay.md");
      // a repeated create, such as a retried request, finds the path taken
      assertInstanceOf(
        yield* failure(files.createAt("essay.md", "one", "chosen-id")),
        FileExistsError,
      );
    }),
  );
});

test("Files -- missing files and versions", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      assertInstanceOf(yield* failure(files.fileAt("nope.md")), FileMissingError);
      assertInstanceOf(yield* failure(files.file("nope")), FileMissingError);
      assertInstanceOf(yield* failure(files.read("nope")), FileMissingError);
      const { file } = yield* files.createAt("essay.md", "one");
      assertInstanceOf(yield* failure(files.read(file.id, "nope")), FileMissingError);
    }),
  );
});

test("Files -- writeAt adds numbered versions to an existing file", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version: first } = yield* files.createAt("essay.md", "one");
      const { version: second } = yield* files.writeAt("essay.md", "two");
      const { version: third } = yield* files.writeAt("essay.md", "three");
      assertEquals([second.seq, third.seq], [2, 3]);
      assertEquals(
        (yield* files.versions(file.id)).map((version) => version.id),
        [first.id, second.id, third.id],
      );
      assertEquals((yield* files.read(file.id)).content, "three");
      assertEquals((yield* files.read(file.id, first.id)).content, "one");
      assertEquals(
        (yield* files.list()).map(({ latest }) => latest.id),
        [third.id],
      );
    }),
  );
});

test("Files -- writeAt of the latest content adds no version but deletes the draft", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version: first } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraft(file.id, first.id, "one, edited");

      const unchanged = yield* files.writeAt("essay.md", "one");
      assertEquals(unchanged, { file, version: first, created: false });
      assertEquals(yield* files.readDraft(file.id), Option.none());

      // content of an older version counts as a change
      yield* files.writeAt("essay.md", "two");
      const restored = yield* files.writeAt("essay.md", "one");
      assertEquals(restored.version.seq, 3);
    }),
  );
});

test("Files -- concurrent writeAt of the same content adds a single version", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file } = yield* files.createAt("essay.md", "one");
      const written = yield* Effect.all(
        ["two", "two", "two"].map((content) => files.writeAt("essay.md", content)),
        { concurrency: "unbounded" },
      );
      assertEquals(new Set(written.map(({ version }) => version.id)).size, 1);
      assertEquals((yield* files.versions(file.id)).length, 2);
    }),
  );
});

test("Files -- concurrent writeAt to an existing file gets consecutive versions", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      yield* files.createAt("essay.md", "zero");
      const written = yield* Effect.all(
        ["a", "b", "c"].map((content) => files.writeAt("essay.md", content)),
        { concurrency: "unbounded" },
      );
      assertEquals(
        written.map(({ version }) => version.seq).toSorted((a, b) => a - b),
        [2, 3, 4],
      );
    }),
  );
});

test("Files -- content over the cap is refused", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const big = "x".repeat(MAX_DOCUMENT_BYTES + 1);
      assertInstanceOf(yield* failure(files.createAt("big.md", big)), FileTooLargeError);
      const { file, version } = yield* files.createAt("essay.md", "small");
      assertInstanceOf(yield* failure(files.writeAt("essay.md", big)), FileTooLargeError);
      assertInstanceOf(
        yield* failure(files.writeDraft(file.id, version.id, big)),
        FileTooLargeError,
      );
    }),
  );
});

test("Files -- a draft is promoted into a version and cleared", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      assertEquals(yield* files.promoteDraft(file.id), { version, promoted: false });

      yield* files.writeDraft(file.id, version.id, "one, edited");
      const draft = yield* files.readDraft(file.id);
      assertEquals(
        Option.map(draft, (d) => d.content),
        Option.some("one, edited"),
      );

      const promoted = yield* files.promoteDraft(file.id);
      assertEquals(promoted.promoted, true);
      assertEquals(promoted.version.seq, 2);
      assertEquals((yield* files.read(file.id)).content, "one, edited");
      assertEquals(yield* files.readDraft(file.id), Option.none());
    }),
  );
});

test("Files -- saving a version clears the draft", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraft(file.id, version.id, "draft");
      yield* files.writeAt("essay.md", "two");
      assertEquals(yield* files.readDraft(file.id), Option.none());
    }),
  );
});

test("Files -- a draft equal to the latest version is cleared without a new version", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraft(file.id, version.id, "one, edited");
      yield* files.writeDraft(file.id, version.id, "one");

      assertEquals(yield* files.promoteDraft(file.id), { version, promoted: false });
      assertEquals(yield* files.readDraft(file.id), Option.none());
      assertEquals((yield* files.versions(file.id)).length, 1);
    }),
  );
});

test("Files -- a file of another workspace reads as missing", async () => {
  await run((other) =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file } = yield* files.createAt("essay.md", "alpha beta");
      assertInstanceOf(yield* other(failure(files.read(file.id))), FileMissingError);
      assertInstanceOf(yield* other(failure(files.versions(file.id))), FileMissingError);
      assertInstanceOf(yield* other(failure(files.fileAt("essay.md"))), FileMissingError);
      assertInstanceOf(yield* other(failure(files.file(file.id))), FileMissingError);
    }),
  );
});

test("Files -- after a save there is no draft left to promote", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraft(file.id, version.id, "draft on one");
      const { version: saved } = yield* files.writeAt("essay.md", "two, from another tab");
      const promoted = yield* files.promoteDraft(file.id);
      assertEquals(promoted, { version: saved, promoted: false });
      assertEquals((yield* files.read(file.id)).content, "two, from another tab");
    }),
  );
});

test("Files -- writeAt creates a file, then saves versions of it", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const first = yield* files.writeAt("essay.md", "one");
      yield* files.writeDraft(first.file.id, first.version.id, "a draft");
      const second = yield* files.writeAt("essay.md", "two");
      assertEquals([first.created, second.created], [true, false]);
      assertEquals(second.file.id, first.file.id);
      assertEquals([first.version.seq, second.version.seq], [1, 2]);
      assertEquals(yield* files.readDraft(first.file.id), Option.none());
    }),
  );
});

test("Files -- concurrent writeAt to a new path lands on a single file", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const results = yield* Effect.all(
        ["a", "b", "c"].map((content) => files.writeAt("essay.md", content)),
        { concurrency: "unbounded" },
      );
      assertEquals(new Set(results.map((result) => result.file.id)).size, 1);
      assertEquals(results.filter((result) => result.created).length, 1);
      assertEquals(
        results.map((result) => result.version.seq).toSorted((a, b) => a - b),
        [1, 2, 3],
      );
    }),
  );
});

test("Files -- promoting clears the draft", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraft(file.id, version.id, "two");
      const promoted = yield* files.promoteDraft(file.id);
      assertEquals(promoted.promoted, true);
      assertEquals(yield* files.readDraft(file.id), Option.none());
    }),
  );
});

test("Files -- a draft edited from an older version is refused", async () => {
  await run(() =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version: first } = yield* files.createAt("essay.md", "one");
      const { version: second } = yield* files.writeAt("essay.md", "two, from another tab");
      assertInstanceOf(
        yield* failure(files.writeDraft(file.id, first.id, "edited from one")),
        DraftStaleError,
      );
      assertEquals(yield* files.readDraft(file.id), Option.none());
      const saved = yield* files.writeDraft(file.id, second.id, "edited from two");
      assertEquals(saved.content, "edited from two");
    }),
  );
});

test("Files -- a draft of a missing file is refused as missing", async () => {
  await run((other) =>
    Effect.gen(function* () {
      const files = yield* Files;
      assertInstanceOf(yield* failure(files.writeDraft("nope", "nope", "x")), FileMissingError);
      const { file, version } = yield* files.createAt("essay.md", "one");
      assertInstanceOf(
        yield* other(failure(files.writeDraft(file.id, version.id, "x"))),
        FileMissingError,
      );
    }),
  );
});
