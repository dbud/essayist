/**
 * A version computes its seq inside its insert, and D1 runs statements one at a time, so concurrent
 * saves of a file get consecutive versions with no conflict to retry. A draft is saved only on the
 * latest version and cleared in the same batch as every new version, so a draft is always on the
 * latest version.
 */

import * as D1Client from "@effect/sql-d1/D1Client";
import { DateTime, Effect, Layer, Option, Schema, Struct } from "effect";
import { SqlSchema, type Statement } from "effect/sql";

import { required } from "#/d1/required.ts";
import { Ids } from "#/idsRef.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import type { Brief } from "./brief.ts";
import { previewOf } from "./preview.ts";
import { Files } from "./service.ts";
import {
  DraftStaleError,
  File,
  FileDraft,
  FileEntry,
  FileExistsError,
  FileMissingError,
  FilePathError,
  FileSnapshot,
  FileTooLargeError,
  FileVersion,
  MAX_DOCUMENT_BYTES,
  FileVersionRef,
} from "./types.ts";

const LatestEdit = Schema.Struct({
  fileId: Schema.String,
  head: Schema.String,
  editedAt: Schema.DateTimeUtcFromString,
});

const checkPath = (path: string) =>
  path.split("/").some((segment) => segment === "" || segment === "." || segment === "..")
    ? Effect.fail(new FilePathError({ path }))
    : Effect.void;

const checkSize = (content: string) => {
  const bytes = new TextEncoder().encode(content).length;
  return bytes > MAX_DOCUMENT_BYTES ? Effect.fail(new FileTooLargeError({ bytes })) : Effect.void;
};

export const layerFilesD1: Layer.Layer<Files, never, D1Client.D1Client> = Layer.effect(
  Files,
  Effect.gen(function* () {
    const client = yield* D1Client.D1Client;
    // a deleted file keeps its row, so every query of the files of a workspace goes through these
    const existing = (wsId: string) => client`wsId = ${wsId} AND deletedAt IS NULL`;
    const existingById = (wsId: string, fileId: string) =>
      client`id = ${fileId} AND ${existing(wsId)}`;
    const existingAtPath = (wsId: string, path: string) =>
      client`path = ${path} AND ${existing(wsId)}`;

    const selectFile = SqlSchema.findOne({
      Request: Schema.Struct({ wsId: Schema.String, fileId: Schema.String }),
      Result: File,
      execute: ({ wsId, fileId }) =>
        client`SELECT * FROM files WHERE ${existingById(wsId, fileId)}`,
    });

    const markDeleted = SqlSchema.findOneOption({
      Request: Schema.Struct({
        wsId: Schema.String,
        fileId: Schema.String,
        deletedAt: Schema.DateTimeUtcFromString,
        deletedBy: Schema.String,
      }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: ({ wsId, fileId, deletedAt, deletedBy }) =>
        client`UPDATE files SET deletedAt = ${deletedAt}, deletedBy = ${deletedBy}
        WHERE ${existingById(wsId, fileId)}
        RETURNING id`,
    });

    const updatePath = SqlSchema.findOneOption({
      Request: Schema.Struct({ wsId: Schema.String, fileId: Schema.String, path: Schema.String }),
      Result: File,
      execute: ({ wsId, fileId, path }) =>
        client`UPDATE files SET path = ${path} WHERE ${existingById(wsId, fileId)} RETURNING *`,
    });

    const selectFileByPath = SqlSchema.findOne({
      Request: Schema.Struct({ wsId: Schema.String, path: Schema.String }),
      Result: File,
      execute: ({ wsId, path }) => client`SELECT * FROM files WHERE ${existingAtPath(wsId, path)}`,
    });

    const selectLatestSnapshot = SqlSchema.findOne({
      Request: Schema.Struct({ fileId: Schema.String }),
      Result: FileSnapshot,
      execute: ({ fileId }) =>
        client`SELECT * FROM file_versions WHERE fileId = ${fileId} ORDER BY seq DESC LIMIT 1`,
    });

    const selectSnapshot = SqlSchema.findOne({
      Request: FileVersionRef,
      Result: FileSnapshot,
      execute: ({ fileId, versionId }) =>
        client`SELECT * FROM file_versions WHERE id = ${versionId} AND fileId = ${fileId}`,
    });

    const selectVersion = SqlSchema.findOne({
      Request: Schema.Struct({ versionId: Schema.String }),
      Result: FileVersion,
      execute: ({ versionId }) =>
        client`SELECT id, fileId, seq, createdAt FROM file_versions WHERE id = ${versionId}`,
    });

    const selectVersions = SqlSchema.findAll({
      Request: Schema.Struct({ fileId: Schema.String }),
      Result: FileVersion,
      execute: ({ fileId }) =>
        client`SELECT id, fileId, seq, createdAt FROM file_versions
        WHERE fileId = ${fileId} ORDER BY seq`,
    });

    const latestVersionIdOf = (fileId: string) =>
      client`(SELECT id FROM file_versions WHERE fileId = ${fileId} ORDER BY seq DESC LIMIT 1)`;

    // runs on every autosave, so the checks are part of the statement: a file of the workspace that
    // is not deleted, and a base that is still the latest version. A new draft copies the base.
    const draftBaseOf = (wsId: string, fileId: string, baseVersionId: string) =>
      client`FROM file_versions
        WHERE id = ${baseVersionId} AND fileId = ${fileId}
          AND EXISTS (SELECT 1 FROM files WHERE ${existingById(wsId, fileId)})
          AND ${latestVersionIdOf(fileId)} = ${baseVersionId}`;

    const upsertDraftContent = SqlSchema.findOne({
      Request: Schema.Struct({
        wsId: Schema.String,
        baseVersionId: Schema.String,
        ...Struct.pick(FileDraft.fields, ["fileId", "content", "updatedAt"]),
      }),
      Result: FileDraft,
      execute: ({ wsId, fileId, baseVersionId, content, updatedAt }) =>
        client`INSERT INTO file_drafts (fileId, content, brief, updatedAt)
        SELECT fileId, ${content}, brief, ${updatedAt} ${draftBaseOf(wsId, fileId, baseVersionId)}
        ON CONFLICT (fileId) DO UPDATE SET
          content = excluded.content,
          updatedAt = excluded.updatedAt
        RETURNING *`,
    });

    const upsertDraftBrief = SqlSchema.findOne({
      Request: Schema.Struct({
        wsId: Schema.String,
        baseVersionId: Schema.String,
        ...Struct.pick(FileDraft.fields, ["fileId", "brief", "updatedAt"]),
      }),
      Result: FileDraft,
      execute: ({ wsId, fileId, baseVersionId, brief, updatedAt }) =>
        client`INSERT INTO file_drafts (fileId, content, brief, updatedAt)
        SELECT fileId, content, ${brief}, ${updatedAt} ${draftBaseOf(wsId, fileId, baseVersionId)}
        ON CONFLICT (fileId) DO UPDATE SET
          brief = excluded.brief,
          updatedAt = excluded.updatedAt
        RETURNING *`,
    });

    const selectDraft = SqlSchema.findOneOption({
      Request: Schema.Struct({ fileId: Schema.String }),
      Result: FileDraft,
      execute: ({ fileId }) => client`SELECT * FROM file_drafts WHERE fileId = ${fileId}`,
    });

    /** The next version seq; `fileId` is a bound id, or a column of the enclosing statement. */
    const nextSeqOf = (fileId: string | Statement.Fragment) =>
      client`COALESCE((SELECT max(seq) FROM file_versions WHERE fileId = ${fileId}), 0) + 1`;

    /** The content and brief of the latest version, as a row value; `fileId` as in `nextSeqOf`. */
    const latestDocumentOf = (fileId: string | Statement.Fragment) =>
      client`(SELECT content, brief FROM file_versions
        WHERE fileId = ${fileId} ORDER BY seq DESC LIMIT 1)`;

    /** The brief of the latest version; `fileId` as in `nextSeqOf`. */
    const latestBriefOf = (fileId: string | Statement.Fragment) =>
      client`(SELECT brief FROM file_versions WHERE fileId = ${fileId} ORDER BY seq DESC LIMIT 1)`;

    // a deleted file keeps its rows, so every operation by id checks the file first
    const getFile = Effect.fn("Files.getFile")(function* (fileId: string) {
      const { wsId } = yield* WorkspaceId;
      return yield* required(selectFile({ wsId, fileId }), () => new FileMissingError({ fileId }));
    });

    // a file always has a version, so none means the file is missing
    const latestSnapshot = (fileId: string) =>
      required(selectLatestSnapshot({ fileId }), () => new FileMissingError({ fileId }));

    /** The entries of the files matching `scope`, a condition on the files table. */
    const selectEntries = Effect.fnUntraced(function* (scope: Statement.Fragment) {
      // a single batch reads both at once, so every listed file has its latest version
      const [fileRows, versionRows] = yield* Effect.orDie(
        client.batch([
          client`SELECT * FROM files WHERE ${scope} ORDER BY path`,
          client`SELECT v.id, v.fileId, v.seq, v.createdAt,
              coalesce(d.head, v.head) AS head, coalesce(d.updatedAt, v.createdAt) AS editedAt
            FROM file_versions v LEFT JOIN file_drafts d ON d.fileId = v.fileId
            WHERE v.fileId IN (SELECT id FROM files WHERE ${scope})
              AND v.seq = (SELECT max(seq) FROM file_versions WHERE fileId = v.fileId)`,
        ]),
      );
      const [files, latestVersions, edits] = yield* Effect.orDie(
        Effect.all([
          Schema.decodeUnknownEffect(Schema.Array(File))(fileRows),
          Schema.decodeUnknownEffect(Schema.Array(FileVersion))(versionRows),
          Schema.decodeUnknownEffect(Schema.Array(LatestEdit))(versionRows),
        ]),
      );
      const latestByFile = new Map(latestVersions.map((version) => [version.fileId, version]));
      const editByFile = new Map(edits.map((edit) => [edit.fileId, edit]));
      return files.flatMap((file) => {
        const latest = latestByFile.get(file.id);
        const edit = editByFile.get(file.id);
        if (latest === undefined || edit === undefined) return [];
        const preview = previewOf(edit.head);
        return [new FileEntry({ file, latest, preview, editedAt: edit.editedAt })];
      });
    });

    const listFiles = Effect.fn("Files.listFiles")(function* () {
      const { wsId } = yield* WorkspaceId;
      return yield* selectEntries(existing(wsId));
    });

    const getEntry = Effect.fn("Files.getEntry")(function* (fileId: string) {
      const { wsId } = yield* WorkspaceId;
      const [entry] = yield* selectEntries(existingById(wsId, fileId));
      if (entry === undefined) return yield* new FileMissingError({ fileId });
      return entry;
    });

    const getFileAt = Effect.fn("Files.getFileAt")(function* (path: string) {
      const { wsId } = yield* WorkspaceId;
      return yield* required(
        selectFileByPath({ wsId, path }),
        () => new FileMissingError({ path }),
      );
    });

    // a write failed: another file holds the path, or the backend failed, which is a defect
    const pathTaken = (path: string) => (cause: unknown) =>
      getFileAt(path).pipe(
        Effect.flatMap(() => Effect.fail(new FileExistsError({ path }))),
        Effect.catchTag("FileMissingError", () => Effect.die(cause)),
      );

    const newFile = Effect.fn("newFile")(function* (path: string, fileId?: string) {
      const { wsId } = yield* WorkspaceId;
      const ids = yield* Ids;
      return new File({
        id: fileId ?? ids.next(),
        wsId,
        path,
        createdAt: yield* DateTime.now,
        deletedAt: Option.none(),
        deletedBy: Option.none(),
      });
    });

    const createAt = Effect.fn("Files.createAt")(function* (
      path: string,
      content: string,
      fileId?: string,
    ) {
      yield* checkPath(path);
      yield* checkSize(content);
      const ids = yield* Ids;
      const file = yield* newFile(path, fileId);
      const snapshot = new FileSnapshot({
        id: ids.next(),
        fileId: file.id,
        seq: 1,
        createdAt: file.createdAt,
        content,
        brief: {},
      });
      const fileRow = yield* Effect.orDie(Schema.encodeEffect(File)(file));
      const versionRow = yield* Effect.orDie(Schema.encodeEffect(FileSnapshot)(snapshot));
      // a single batch, so a file never exists without its first version; a taken id is a defect
      yield* Effect.catch(
        client.batch([
          client`INSERT INTO files ${client.insert([fileRow])}`,
          client`INSERT INTO file_versions ${client.insert([versionRow])}`,
        ]),
        pathTaken(path),
      );
      return { file, version: new FileVersion(snapshot) };
    });

    const writeAt = Effect.fn("Files.writeAt")(function* (
      path: string,
      content: string,
      brief?: Brief,
    ) {
      yield* checkPath(path);
      yield* checkSize(content);
      const briefJson = yield* Effect.orDie(
        Schema.encodeEffect(Schema.NullOr(FileSnapshot.fields.brief))(brief ?? null),
      );
      const { wsId } = yield* WorkspaceId;
      const ids = yield* Ids;
      const candidate = yield* newFile(path);
      const fileRow = yield* Effect.orDie(Schema.encodeEffect(File)(candidate));
      const versionId = ids.next();
      // a single batch, so a new file never exists without its first version: the file row goes in
      // only when no file holds the path, and the version goes to whichever file does. The version
      // is read in the same batch, before any later write.
      const target = client`SELECT id FROM files WHERE ${existingAtPath(wsId, path)}`;
      // the given brief, else that of the latest version; a new file starts with an empty one
      const newBrief = client`COALESCE(${briefJson}, ${latestBriefOf(client`files.id`)}, '{}')`;
      const rows = yield* Effect.orDie(
        client.batch([
          client`INSERT INTO files ${client.insert([fileRow])}
            ON CONFLICT (wsId, path) WHERE deletedAt IS NULL DO NOTHING`,
          client`INSERT INTO file_versions (id, fileId, seq, createdAt, content, brief)
            SELECT ${versionId}, id, ${nextSeqOf(client`files.id`)}, ${fileRow.createdAt},
              ${content}, ${newBrief}
            FROM files WHERE ${existingAtPath(wsId, path)}
              AND (${content}, ${newBrief}) IS NOT ${latestDocumentOf(client`files.id`)}`,
          client`DELETE FROM file_drafts WHERE fileId = (${target})`,
          client`SELECT id, fileId, seq, createdAt FROM file_versions
            WHERE fileId = (${target}) ORDER BY seq DESC LIMIT 1`,
        ]),
      );
      const [version] = yield* Effect.orDie(
        Schema.decodeUnknownEffect(Schema.Tuple([FileVersion]))(rows.at(-1)),
      );
      // the batch wrote the file, so a missing one is a defect
      const file = yield* Effect.orDie(getFileAt(path));
      return { file, version, created: file.id === candidate.id };
    });

    const read = Effect.fn("Files.read")(function* (fileId: string, versionId?: string) {
      yield* getFile(fileId);
      if (versionId === undefined) return yield* latestSnapshot(fileId);
      return yield* required(
        selectSnapshot({ fileId, versionId }),
        () => new FileMissingError({ fileId, versionId }),
      );
    });

    const listVersions = Effect.fn("Files.listVersions")(function* (fileId: string) {
      yield* getFile(fileId);
      return yield* Effect.orDie(selectVersions({ fileId }));
    });

    /** Turn a draft upsert that saved nothing into the error of the missing file or stale base. */
    const savedDraft = (
      upsert: ReturnType<typeof upsertDraftContent>,
      fileId: string,
      baseVersionId: string,
    ) =>
      Effect.catchTags(
        upsert,
        {
          // nothing saved: the file is missing, or a newer version was saved
          NoSuchElementError: () =>
            Effect.andThen(
              getFile(fileId),
              Effect.fail(new DraftStaleError({ fileId, baseVersionId })),
            ),
        },
        Effect.die,
      );

    const writeDraftContent = Effect.fn("Files.writeDraftContent")(function* (
      fileId: string,
      baseVersionId: string,
      content: string,
    ) {
      yield* checkSize(content);
      const { wsId } = yield* WorkspaceId;
      const updatedAt = yield* DateTime.now;
      return yield* savedDraft(
        upsertDraftContent({ wsId, fileId, baseVersionId, content, updatedAt }),
        fileId,
        baseVersionId,
      );
    });

    const writeDraftBrief = Effect.fn("Files.writeDraftBrief")(function* (
      fileId: string,
      baseVersionId: string,
      brief: Brief,
    ) {
      const { wsId } = yield* WorkspaceId;
      const updatedAt = yield* DateTime.now;
      return yield* savedDraft(
        upsertDraftBrief({ wsId, fileId, baseVersionId, brief, updatedAt }),
        fileId,
        baseVersionId,
      );
    });

    const readDraft = Effect.fn("Files.readDraft")(function* (fileId: string) {
      yield* getFile(fileId);
      return yield* Effect.orDie(selectDraft({ fileId }));
    });

    const promoteDraft = Effect.fn("Files.promoteDraft")(function* (fileId: string) {
      yield* getFile(fileId);
      const ids = yield* Ids;
      const versionId = ids.next();
      const createdAt = DateTime.formatIso(yield* DateTime.now);
      // a single batch, so the draft never outlives its promotion
      yield* Effect.orDie(
        client.batch([
          client`INSERT INTO file_versions (id, fileId, seq, createdAt, content, brief)
            SELECT ${versionId}, fileId, ${nextSeqOf(fileId)}, ${createdAt}, content, brief
            FROM file_drafts WHERE fileId = ${fileId}
              AND (content, brief) IS NOT ${latestDocumentOf(fileId)}`,
          client`DELETE FROM file_drafts WHERE fileId = ${fileId}`,
        ]),
      );
      return yield* Effect.catchTags(
        Effect.map(selectVersion({ versionId }), (version) => ({ version, promoted: true })),
        {
          // no version was written: there was no draft, or it was unchanged
          NoSuchElementError: () =>
            Effect.map(latestSnapshot(fileId), (latest) => ({
              version: new FileVersion(latest),
              promoted: false,
            })),
        },
        Effect.die,
      );
    });

    const remove = Effect.fn("Files.remove")(function* (fileId: string, deletedBy: string) {
      const { wsId } = yield* WorkspaceId;
      const deletedAt = yield* DateTime.now;
      const row = yield* Effect.orDie(markDeleted({ wsId, fileId, deletedAt, deletedBy }));
      if (Option.isNone(row)) return yield* Effect.fail(new FileMissingError({ fileId }));
    });

    const rename = Effect.fn("Files.rename")(function* (fileId: string, path: string) {
      yield* checkPath(path);
      const { wsId } = yield* WorkspaceId;
      const row = yield* updatePath({ wsId, fileId, path }).pipe(Effect.catch(pathTaken(path)));
      if (Option.isNone(row)) return yield* Effect.fail(new FileMissingError({ fileId }));
      return row.value;
    });

    return Files.of({
      listFiles,
      getEntry,
      getFileAt,
      getFile,
      createAt,
      writeAt,
      read,
      listVersions,
      writeDraftContent,
      writeDraftBrief,
      readDraft,
      promoteDraft,
      remove,
      rename,
    });
  }),
);
