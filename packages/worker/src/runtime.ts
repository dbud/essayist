import {
  type CoreServices,
  createStubModelClient,
  layerCoreD1,
  layerD1,
  layerRemoteProvider,
  ModelClient,
  ModelProvider,
  ReviewPacing,
  type RunDrivers,
} from "@essayist/core";
import { Effect, Layer, LogLevel, ManagedRuntime, References } from "effect";

import { env, type GoogleConfig, googleConfigLayer, type WorkerEnv } from "./env.ts";
import { logLayer } from "./log.ts";
import { layerRunDrivers } from "./reviews/runDrivers.ts";
import { layerSentry } from "./sentry.ts";

export type WorkerServices = CoreServices | ReviewPacing | ModelClient | RunDrivers | GoogleConfig;

export type WorkerRuntime = ManagedRuntime.ManagedRuntime<WorkerServices, never>;

function parseLogLevel(raw: string | undefined) {
  const wanted = (raw ?? "info").toLowerCase();
  const level = LogLevel.values.find((candidate) => candidate.toLowerCase() === wanted);
  return level ?? "Info";
}

type RuntimeLayer = Layer.Layer<WorkerServices>;

interface RuntimeCell {
  readonly layer: RuntimeLayer;
  readonly runtime: WorkerRuntime;
}

/** Claude through the model server of `vite dev` when `DEV_MODEL_URL` is set; the stub otherwise.
/** */
function layerModelClient(e: WorkerEnv): Layer.Layer<ModelClient> {
  if (import.meta.env.DEV && e.devModelUrl !== undefined) {
    return ModelClient.layer.pipe(
      Layer.provide(layerOnlyModel(e.devModel)),
      Layer.provide(layerRemoteProvider(e.devModelUrl)),
    );
  }
  return Layer.succeed(
    ModelClient,
    createStubModelClient({ delayMs: e.stubModelDelayMs, faultyProposals: e.stubModelFaults }),
  );
}

/** Sends every request to `model`, whichever models it names. */
function layerOnlyModel(model: string): Layer.Layer<ModelProvider, never, ModelProvider> {
  return Layer.effect(
    ModelProvider,
    Effect.map(ModelProvider, (provider) =>
      ModelProvider.of({
        complete: (request) => provider.complete({ ...request, models: [model] }),
      }),
    ),
  );
}

const cells = new Map<WorkerEnv, RuntimeCell>();

// One cell per env snapshot. env() memoizes the snapshot per isolate, so a cell builds once per
// isolate: its layer, its runtime, and the D1 client inside the layer.
function cell(workerEnv: WorkerEnv): RuntimeCell {
  return cells.getOrInsertComputed(workerEnv, (e) => {
    const layer: RuntimeLayer = Layer.mergeAll(
      layerCoreD1,
      layerModelClient(e),
      layerRunDrivers(e.runDriver),
      Layer.succeed(ReviewPacing, {
        heartbeatMs: e.driverHeartbeatMs,
        staleMs: e.driverStaleMs,
        retryMs: e.driverRetryMs,
      }),
      googleConfigLayer(e),
      logLayer,
      layerSentry,
      Layer.succeed(References.MinimumLogLevel, parseLogLevel(e.logLevel)),
    ).pipe(Layer.provide(layerD1(e.db)));
    return { layer, runtime: ManagedRuntime.make(layer) };
  });
}

export function runtimeLayer(e: WorkerEnv): RuntimeLayer {
  return cell(e).layer;
}

export function runtime(e: WorkerEnv): WorkerRuntime {
  return cell(e).runtime;
}

/** Runs `effect` with the services of the worker, for a request or a cron job. */
export function runEffect<A, E>(
  bindings: Cloudflare.Env,
  effect: Effect.Effect<A, E, WorkerServices>,
): Promise<A> {
  return runtime(env(bindings)).runPromise(effect);
}
