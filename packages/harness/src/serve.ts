import type { IncomingMessage, ServerResponse } from "node:http";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ModelProvider, serveRemoteProvider } from "@essayist/core";
import { Console, Duration, Effect, Exit, Layer, ManagedRuntime, Scope } from "effect";

import { layerClaude } from "./claude.ts";

export interface ClaudeServer {
  /** Handles a request of a `layerRemoteProvider` client. */
  readonly handle: (req: IncomingMessage, res: ServerResponse) => void;
  readonly close: () => Promise<void>;
}

/** Prints the model, the duration and the outcome of each call. */
const layerCallLog = Layer.effect(
  ModelProvider,
  Effect.map(ModelProvider, (provider) =>
    ModelProvider.of({
      complete: (request) =>
        provider.complete(request).pipe(
          Effect.timed,
          Effect.tap(([duration]) =>
            Console.log(
              `claude ${request.models[0]}: ${Math.round(Duration.toSeconds(duration))} s`,
            ),
          ),
          Effect.map(([, reply]) => reply),
          Effect.tapError((error) =>
            Console.log(`claude ${request.models[0]}: failed: ${error.message}`),
          ),
        ),
    }),
  ),
);

/**
 * Serves `layerClaude` to `layerRemoteProvider` clients through a Node request handler. A client
 * that disconnects stops its call.
 */
export async function startClaudeServer(): Promise<ClaudeServer> {
  const runtime = ManagedRuntime.make(
    layerCallLog.pipe(Layer.provide(layerClaude()), Layer.provide(NodeServices.layer)),
  );
  const scope = await runtime.runPromise(Scope.make());
  const handle = await runtime.runPromise(
    serveRemoteProvider.pipe(
      Effect.flatMap((app) => NodeHttpServer.makeHandler(Effect.interruptible(app), { scope })),
      Scope.provide(scope),
    ),
  );
  const close = async () => {
    await runtime.runPromise(Scope.close(scope, Exit.void));
    await runtime.dispose();
  };
  return { handle, close };
}
