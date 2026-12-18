/** Review marks as an Effect service. Reads are scoped to the current workspace. */

import { Context, type Effect } from "effect";

import type { Anchor } from "#/text/anchor.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import type { Mark } from "./types.ts";

export interface MarkInput extends Anchor {
  readonly runId: string;
  readonly label: string;
  readonly comment: string;
}

export interface Interface {
  /**
   * Store a mark of a run. Saving the same mark again returns the stored one, so a resumed run adds
   * no duplicates. It does not check the workspace of the run: callers already read the run in the
   * current workspace.
   */
  save(input: MarkInput): Effect.Effect<Mark>;
  /** The marks of a run, in the order of the text. */
  listMarks(runId: string): Effect.Effect<ReadonlyArray<Mark>, never, WorkspaceId>;
}

export class Marks extends Context.Service<Marks, Interface>()("@essayist/core/marks/Marks") {}
