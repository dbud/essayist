import * as D1Client from "@effect/sql-d1/D1Client";
import { DateTime, Effect, Layer, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { Ids } from "#/idsRef.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { type MarkInput, Marks } from "./service.ts";
import { Mark } from "./types.ts";

export const layerMarksD1: Layer.Layer<Marks, never, D1Client.D1Client> = Layer.effect(
  Marks,
  Effect.gen(function* () {
    const client = yield* D1Client.D1Client;
    const insertMark = SqlSchema.void({
      Request: Mark,
      execute: (row) => client`INSERT INTO marks ${client.insert([row])}`,
    });

    const findSameMark = SqlSchema.findOneOption({
      Request: Schema.Struct({
        runId: Schema.String,
        offset: Schema.Int,
        length: Schema.Int,
        label: Schema.String,
        comment: Schema.String,
      }),
      Result: Mark,
      execute: ({ runId, offset, length, label, comment }) =>
        client`SELECT * FROM marks
        WHERE runId = ${runId} AND offset = ${offset} AND length = ${length}
          AND label = ${label} AND comment = ${comment}
        LIMIT 1`,
    });

    const findRunMarks = SqlSchema.findAll({
      Request: Schema.Struct({ wsId: Schema.String, runId: Schema.String }),
      Result: Mark,
      execute: ({ wsId, runId }) =>
        client`SELECT m.* FROM marks m
        JOIN review_runs r ON r.id = m.runId
        JOIN files f ON f.id = r.fileId
        WHERE m.runId = ${runId} AND f.wsId = ${wsId}
        ORDER BY m.createdAt, m.rowid`,
    });

    // TODO -- check that the run is in the current workspace, as ofRun does
    const save = (input: MarkInput) =>
      Effect.gen(function* () {
        const { runId, offset, length, label, comment } = input;
        const same = yield* Effect.orDie(findSameMark({ runId, offset, length, label, comment }));
        if (Option.isSome(same)) return same.value;

        const ids = yield* Ids;
        const created = new Mark({ ...input, id: ids.next(), createdAt: yield* DateTime.now });
        yield* Effect.orDie(insertMark(created));
        return created;
      });

    const ofRun = (runId: string) =>
      Effect.gen(function* () {
        const { wsId } = yield* WorkspaceId;
        return yield* Effect.orDie(findRunMarks({ wsId, runId }));
      });

    return Marks.of({ save, ofRun });
  }),
);
