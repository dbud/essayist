import * as D1Client from "@effect/sql-d1/D1Client";
import { DateTime, Effect, Layer, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { required } from "#/d1/required.ts";
import { FileMissingError } from "#/files/types.ts";
import { Ids } from "#/idsRef.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { ReviewRunActiveError, ReviewRunMissingError, ReviewRuns } from "./service.ts";
import { CompiledPass, ReviewRun, ReviewRunStatus, RunResult } from "./types.ts";

export const layerReviewRunsD1: Layer.Layer<ReviewRuns, never, D1Client.D1Client> = Layer.effect(
  ReviewRuns,
  Effect.gen(function* () {
    const client = yield* D1Client.D1Client;
    const inWorkspace = (wsId: string) =>
      client`fileId IN (SELECT id FROM files WHERE wsId = ${wsId})`;
    const onVersion = (versionId: string | undefined) =>
      versionId === undefined ? client`` : client` AND versionId = ${versionId}`;

    // inserts nothing when the file is deleted, in another workspace, or already has a running run
    const insertRun = SqlSchema.findOneOption({
      Request: Schema.Struct({
        wsId: Schema.String,
        runId: Schema.String,
        fileId: Schema.String,
        versionId: Schema.String,
        reviewPassId: Schema.String,
        compiled: Schema.fromJsonString(CompiledPass),
        startedAt: Schema.DateTimeUtcFromString,
      }),
      Result: ReviewRun,
      execute: ({ wsId, runId, fileId, versionId, reviewPassId, compiled, startedAt }) =>
        client`INSERT INTO review_runs (id, fileId, versionId, reviewPassId, compiled, status, startedAt)
        SELECT ${runId}, ${fileId}, ${versionId}, ${reviewPassId}, ${compiled}, 'running',
          ${startedAt}
        WHERE EXISTS (SELECT 1 FROM file_versions v JOIN files f ON f.id = v.fileId
          WHERE v.id = ${versionId} AND v.fileId = ${fileId}
            AND f.wsId = ${wsId} AND f.deletedAt IS NULL)
        ON CONFLICT DO NOTHING
        RETURNING *`,
    });

    const findCompiled = SqlSchema.findOne({
      Request: Schema.Struct({ wsId: Schema.String, runId: Schema.String }),
      Result: Schema.Struct({ compiled: Schema.fromJsonString(CompiledPass) }),
      execute: ({ wsId, runId }) =>
        client`SELECT compiled FROM review_runs WHERE id = ${runId} AND ${inWorkspace(wsId)}`,
    });

    const findRun = SqlSchema.findOne({
      Request: Schema.Struct({ wsId: Schema.String, runId: Schema.String }),
      Result: ReviewRun,
      execute: ({ wsId, runId }) =>
        client`SELECT * FROM review_runs WHERE id = ${runId} AND ${inWorkspace(wsId)}`,
    });

    const findActiveRun = SqlSchema.findOneOption({
      Request: Schema.Struct({ fileId: Schema.String }),
      Result: Schema.Struct({ id: Schema.String, versionId: Schema.String }),
      execute: ({ fileId }) =>
        client`SELECT id, versionId FROM review_runs WHERE fileId = ${fileId} AND status = 'running'`,
    });

    const findRuns = SqlSchema.findAll({
      Request: Schema.Struct({ wsId: Schema.String, fileId: Schema.optional(Schema.String) }),
      Result: ReviewRun,
      execute: ({ wsId, fileId }) =>
        client`SELECT * FROM review_runs WHERE ${inWorkspace(wsId)}
        ${fileId === undefined ? client`` : client` AND fileId = ${fileId}`}
        ORDER BY startedAt DESC, rowid DESC`,
    });

    const settleRun = SqlSchema.findOne({
      Request: Schema.Struct({
        wsId: Schema.String,
        runId: Schema.String,
        status: ReviewRunStatus,
        at: Schema.DateTimeUtcFromString,
        result: Schema.NullOr(Schema.fromJsonString(RunResult)),
        error: Schema.NullOr(Schema.String),
      }),
      Result: ReviewRun,
      execute: ({ wsId, runId, status, at, result, error }) =>
        client`UPDATE review_runs
        SET status = ${status}, completedAt = ${at}, result = ${result}, error = ${error},
          leaseOwner = NULL, heartbeatAt = NULL
        WHERE id = ${runId} AND ${inWorkspace(wsId)}
        RETURNING *`,
    });

    const claimLease = SqlSchema.findOneOption({
      Request: Schema.Struct({
        wsId: Schema.String,
        runId: Schema.String,
        owner: Schema.String,
        at: Schema.DateTimeUtcFromString,
        staleBefore: Schema.DateTimeUtcFromString,
      }),
      Result: ReviewRun,
      execute: ({ wsId, runId, owner, at, staleBefore }) =>
        client`UPDATE review_runs SET leaseOwner = ${owner}, heartbeatAt = ${at}
        WHERE id = ${runId} AND ${inWorkspace(wsId)} AND status = 'running'
          AND (leaseOwner IS NULL OR leaseOwner = ${owner} OR heartbeatAt < ${staleBefore})
        RETURNING *`,
    });

    const renewLease = SqlSchema.findOneOption({
      Request: Schema.Struct({
        wsId: Schema.String,
        runId: Schema.String,
        owner: Schema.String,
        at: Schema.DateTimeUtcFromString,
      }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: ({ wsId, runId, owner, at }) =>
        client`UPDATE review_runs SET heartbeatAt = ${at}
        WHERE id = ${runId} AND ${inWorkspace(wsId)} AND leaseOwner = ${owner}
        RETURNING id`,
    });

    const deleteSettledRun = SqlSchema.findOneOption({
      Request: Schema.Struct({ wsId: Schema.String, runId: Schema.String }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: ({ wsId, runId }) =>
        client`DELETE FROM review_runs
        WHERE id = ${runId} AND ${inWorkspace(wsId)} AND status <> 'running'
        RETURNING id`,
    });

    // deletes nothing while a run in scope is running
    const deleteFileRuns = SqlSchema.findAll({
      Request: Schema.Struct({
        wsId: Schema.String,
        fileId: Schema.String,
        versionId: Schema.optional(Schema.String),
      }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: ({ wsId, fileId, versionId }) =>
        client`DELETE FROM review_runs
        WHERE fileId = ${fileId} AND ${inWorkspace(wsId)} ${onVersion(versionId)}
          AND NOT EXISTS (SELECT 1 FROM review_runs
            WHERE fileId = ${fileId} AND status = 'running' ${onVersion(versionId)})
        RETURNING id`,
    });

    const findStaleRuns = SqlSchema.findAll({
      Request: Schema.Struct({ staleBefore: Schema.DateTimeUtcFromString }),
      Result: Schema.Struct({ runId: Schema.String, wsId: Schema.String }),
      execute: ({ staleBefore }) =>
        client`SELECT r.id AS runId, f.wsId FROM review_runs r JOIN files f ON f.id = r.fileId
        WHERE r.status = 'running'
          AND (r.heartbeatAt IS NULL OR r.heartbeatAt < ${staleBefore})
        ORDER BY r.startedAt
        LIMIT 100`,
    });

    const missing = (runId: string) => () => new ReviewRunMissingError({ runId });

    const getRun = Effect.fn("ReviewRuns.getRun")(function* (runId: string) {
      const { wsId } = yield* WorkspaceId;
      return yield* required(findRun({ wsId, runId }), missing(runId));
    });

    const getCompiledPass = Effect.fn("ReviewRuns.getCompiledPass")(function* (runId: string) {
      const { wsId } = yield* WorkspaceId;
      const { compiled } = yield* required(findCompiled({ wsId, runId }), missing(runId));
      return compiled;
    });

    const createRun = Effect.fn("ReviewRuns.createRun")(function* (input: {
      fileId: string;
      versionId: string;
      reviewPassId: string;
      compiled: CompiledPass;
    }) {
      const { wsId } = yield* WorkspaceId;
      const ids = yield* Ids;
      const created = yield* Effect.orDie(
        insertRun({ ...input, wsId, runId: ids.next(), startedAt: yield* DateTime.now }),
      );
      if (Option.isSome(created)) return created.value;
      const active = yield* Effect.orDie(findActiveRun(input));
      if (Option.isNone(active)) return yield* Effect.fail(new FileMissingError(input));
      return yield* Effect.fail(new ReviewRunActiveError({ runId: active.value.id }));
    });

    const listRuns = Effect.fn("ReviewRuns.listRuns")(function* (fileId?: string) {
      const { wsId } = yield* WorkspaceId;
      return yield* Effect.orDie(findRuns({ wsId, fileId }));
    });

    const settle = Effect.fn("settle")(function* (
      runId: string,
      status: ReviewRunStatus,
      ended: { result?: RunResult; error?: string },
    ) {
      const { wsId } = yield* WorkspaceId;
      return yield* required(
        settleRun({
          wsId,
          runId,
          status,
          at: yield* DateTime.now,
          result: ended.result ?? null,
          error: ended.error ?? null,
        }),
        missing(runId),
      );
    });

    const completeRun = Effect.fn("ReviewRuns.completeRun")((runId: string, result?: RunResult) =>
      settle(runId, "completed", result === undefined ? {} : { result }),
    );

    const failRun = Effect.fn("ReviewRuns.failRun")((runId: string, error: string) =>
      settle(runId, "failed", { error }),
    );

    const claimRun = Effect.fn("ReviewRuns.claimRun")(function* (
      runId: string,
      { owner, staleMs }: { owner: string; staleMs: number },
    ) {
      const { wsId } = yield* WorkspaceId;
      const at = yield* DateTime.now;
      const staleBefore = DateTime.subtract(at, { milliseconds: staleMs });
      return yield* Effect.orDie(claimLease({ wsId, runId, owner, at, staleBefore }));
    });

    const heartbeatRun = Effect.fn("ReviewRuns.heartbeatRun")(function* (
      runId: string,
      owner: string,
    ) {
      const { wsId } = yield* WorkspaceId;
      const renewed = yield* Effect.orDie(
        renewLease({ wsId, runId, owner, at: yield* DateTime.now }),
      );
      return Option.isSome(renewed);
    });

    const deleteRun = Effect.fn("ReviewRuns.deleteRun")(function* (runId: string) {
      const { wsId } = yield* WorkspaceId;
      const deleted = yield* Effect.orDie(deleteSettledRun({ wsId, runId }));
      if (Option.isSome(deleted)) return;
      yield* getRun(runId);
      return yield* Effect.fail(new ReviewRunActiveError({ runId }));
    });

    const deleteRuns = Effect.fn("ReviewRuns.deleteRuns")(function* (
      fileId: string,
      versionId?: string,
    ) {
      const { wsId } = yield* WorkspaceId;
      const deleted = yield* Effect.orDie(deleteFileRuns({ wsId, fileId, versionId }));
      if (deleted.length > 0) return deleted.length;
      const active = yield* Effect.orDie(findActiveRun({ fileId }));
      if (Option.isNone(active)) return 0;
      if (versionId !== undefined && active.value.versionId !== versionId) return 0;
      return yield* Effect.fail(new ReviewRunActiveError({ runId: active.value.id }));
    });

    const staleRuns = Effect.fn("ReviewRuns.staleRuns")(function* (staleMs: number) {
      const staleBefore = DateTime.subtract(yield* DateTime.now, { milliseconds: staleMs });
      return yield* Effect.orDie(findStaleRuns({ staleBefore }));
    });

    return ReviewRuns.of({
      createRun,
      getRun,
      getCompiledPass,
      listRuns,
      completeRun,
      failRun,
      claimRun,
      heartbeatRun,
      deleteRun,
      deleteRuns,
      staleRuns,
    });
  }),
);
