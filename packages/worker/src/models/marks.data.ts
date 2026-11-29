import { Mark } from "@essayist/core";
import { Schema } from "effect";

export const MarkData = Mark.json;
export type MarkData = typeof MarkData.Encoded;

export const MarksData = Schema.Array(MarkData);
export type MarksData = typeof MarksData.Encoded;
