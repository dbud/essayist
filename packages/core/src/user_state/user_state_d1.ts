import * as D1Client from "@effect/sql-d1/D1Client";
import { DateTime, Effect, Layer, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { UserState } from "./service.ts";

export const layerUserStateD1: Layer.Layer<UserState, never, D1Client.D1Client> = Layer.effect(
  UserState,
  Effect.gen(function* () {
    const client = yield* D1Client.D1Client;
    const selectLastOpened = SqlSchema.findOneOption({
      Request: Schema.Struct({ userId: Schema.String }),
      Result: Schema.Struct({ wsId: Schema.String }),
      execute: ({ userId }) =>
        client`SELECT s.wsId FROM user_workspace_state s JOIN workspaces w ON w.id = s.wsId
        WHERE s.userId = ${userId} AND w.deletedAt IS NULL
        ORDER BY s.openedAt DESC
        LIMIT 1`,
    });

    const upsertOpened = SqlSchema.void({
      Request: Schema.Struct({
        userId: Schema.String,
        wsId: Schema.String,
        at: Schema.DateTimeUtcFromString,
      }),
      execute: ({ userId, wsId, at }) =>
        client`INSERT INTO user_workspace_state (userId, wsId, openedAt)
        VALUES (${userId}, ${wsId}, ${at})
        ON CONFLICT (userId, wsId) DO UPDATE SET openedAt = excluded.openedAt`,
    });

    const selectSelectedFile = SqlSchema.findOneOption({
      Request: Schema.Struct({ userId: Schema.String, wsId: Schema.String }),
      Result: Schema.Struct({ fileId: Schema.String }),
      execute: ({ userId, wsId }) =>
        client`SELECT f.id AS fileId FROM user_workspace_state s JOIN files f ON f.id = s.selectedFileId
        WHERE s.userId = ${userId} AND s.wsId = ${wsId} AND f.deletedAt IS NULL`,
    });

    // selecting a file in a workspace not opened before opens it
    const upsertSelectedFile = SqlSchema.void({
      Request: Schema.Struct({
        userId: Schema.String,
        wsId: Schema.String,
        fileId: Schema.String,
        at: Schema.DateTimeUtcFromString,
      }),
      execute: ({ userId, wsId, fileId, at }) =>
        client`INSERT INTO user_workspace_state (userId, wsId, selectedFileId, openedAt)
        SELECT ${userId}, ${wsId}, id, ${at} FROM files
        WHERE wsId = ${wsId} AND id = ${fileId} AND deletedAt IS NULL
        ON CONFLICT (userId, wsId) DO UPDATE SET selectedFileId = excluded.selectedFileId`,
    });

    const findSelectedWorkspace = Effect.fn("UserState.findSelectedWorkspace")((userId: string) =>
      Effect.map(
        Effect.orDie(selectLastOpened({ userId })),
        Option.map(({ wsId }) => wsId),
      ),
    );

    const setSelectedWorkspace = Effect.fn("UserState.setSelectedWorkspace")(function* (
      userId: string,
      wsId: string,
    ) {
      yield* Effect.orDie(upsertOpened({ userId, wsId, at: yield* DateTime.now }));
    });

    const findSelectedFile = Effect.fn("UserState.findSelectedFile")(
      (userId: string, wsId: string) =>
        Effect.map(
          Effect.orDie(selectSelectedFile({ userId, wsId })),
          Option.map(({ fileId }) => fileId),
        ),
    );

    const setSelectedFile = Effect.fn("UserState.setSelectedFile")(function* (
      userId: string,
      wsId: string,
      fileId: string,
    ) {
      yield* Effect.orDie(upsertSelectedFile({ userId, wsId, fileId, at: yield* DateTime.now }));
    });

    return UserState.of({
      findSelectedWorkspace,
      setSelectedWorkspace,
      findSelectedFile,
      setSelectedFile,
    });
  }),
);
