/**
 * Files, their versions and drafts, as an Effect service. A version is an immutable snapshot of a
 * file; the draft is the unsaved working copy on top of the latest version. Everything is scoped to
 * the current workspace: a file of another workspace, or a deleted file, reads as missing.
 */

import { Context, type Effect, type Option } from "effect";

import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import type { Brief } from "./brief.ts";
import type {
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
} from "./types.ts";

export interface Interface {
  /** The files of the workspace, sorted by path. */
  listFiles(): Effect.Effect<Array<FileEntry>, never, WorkspaceId>;
  /** The entry of a single file, as in `listFiles`. */
  getEntry(fileId: string): Effect.Effect<FileEntry, FileMissingError, WorkspaceId>;
  getFileAt(path: string): Effect.Effect<File, FileMissingError, WorkspaceId>;
  getFile(fileId: string): Effect.Effect<File, FileMissingError, WorkspaceId>;
  /** Create a file at a path, with the given id or a new one. */
  createAt(
    path: string,
    content: string,
    fileId?: string,
  ): Effect.Effect<
    { file: File; version: FileVersion },
    FileExistsError | FilePathError | FileTooLargeError,
    WorkspaceId
  >;
  /**
   * Save the content at a path as the latest version, creating the file when there is none. Without
   * a brief, the version keeps the brief of the latest version. Content and brief equal to the
   * latest version add no version. The draft of the file is deleted.
   */
  writeAt(
    path: string,
    content: string,
    brief?: Brief,
  ): Effect.Effect<
    { file: File; version: FileVersion; created: boolean },
    FilePathError | FileTooLargeError,
    WorkspaceId
  >;

  /** A version with its content: the latest, or the given one. */
  read(
    fileId: string,
    versionId?: string,
  ): Effect.Effect<FileSnapshot, FileMissingError, WorkspaceId>;
  /** The versions of a file, oldest first. */
  listVersions(
    fileId: string,
  ): Effect.Effect<ReadonlyArray<FileVersion>, FileMissingError, WorkspaceId>;
  /**
   * Save `content` to the draft of a file opened at `baseVersionId`; refused when that is no longer
   * the latest version. A new draft takes the brief of that version.
   */
  writeDraftContent(
    fileId: string,
    baseVersionId: string,
    content: string,
  ): Effect.Effect<FileDraft, FileMissingError | FileTooLargeError | DraftStaleError, WorkspaceId>;
  /** Save `brief` to the draft of a file, as `writeDraftContent` saves content. */
  writeDraftBrief(
    fileId: string,
    baseVersionId: string,
    brief: Brief,
  ): Effect.Effect<FileDraft, FileMissingError | DraftStaleError, WorkspaceId>;
  readDraft(fileId: string): Effect.Effect<Option.Option<FileDraft>, FileMissingError, WorkspaceId>;
  /**
   * Save the draft as a new version and clear it. Without a draft, or with a draft whose content
   * and brief equal the latest version, no version is added and the latest is returned.
   */
  promoteDraft(
    fileId: string,
  ): Effect.Effect<{ version: FileVersion; promoted: boolean }, FileMissingError, WorkspaceId>;
  /**
   * Mark a file deleted, which frees its path. Its versions, draft and reviews stay, so it reads as
   * missing but nothing is lost.
   */
  remove(fileId: string, deletedBy: string): Effect.Effect<void, FileMissingError, WorkspaceId>;
  /** Move a file to another path, folders included; its id, versions and reviews stay. */
  rename(
    fileId: string,
    path: string,
  ): Effect.Effect<File, FileExistsError | FileMissingError | FilePathError, WorkspaceId>;
}

export class Files extends Context.Service<Files, Interface>()("@essayist/core/files/Files") {}
