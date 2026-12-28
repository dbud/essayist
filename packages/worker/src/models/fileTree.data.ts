import { File, FileEntry } from "@essayist/core";
import { Schema } from "effect";

export const FileData = File.json;
export type FileData = typeof FileData.Encoded;

export const FileEntryData = FileEntry.json;
export type FileEntryData = typeof FileEntryData.Encoded;

export const FileTreeData = Schema.Struct({
  files: Schema.Array(FileEntryData),
  selectedFileId: Schema.NullOr(Schema.String),
  selectedVersionId: Schema.NullOr(Schema.String),
});

export type FileTreeData = typeof FileTreeData.Encoded;
