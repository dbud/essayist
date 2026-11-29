import { File, FileVersion } from "@essayist/core";
import { Schema } from "effect";

export const FileData = File.json;
export type FileData = typeof FileData.Encoded;

export const FileEntryData = Schema.Struct({ file: FileData, latest: FileVersion.json });
export type FileEntryData = typeof FileEntryData.Encoded;

export const FileTreeData = Schema.Struct({
  files: Schema.Array(FileEntryData),
  selectedFileId: Schema.NullOr(Schema.String),
  selectedVersionId: Schema.NullOr(Schema.String),
});

export type FileTreeData = typeof FileTreeData.Encoded;
