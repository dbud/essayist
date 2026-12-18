/** Calls to a `ModelProvider` of another process, as RPCs over HTTP. */

import { Effect, Layer, type Scope } from "effect";
import { FetchHttpClient, type HttpServerRequest, type HttpServerResponse } from "effect/http";
import { Rpc, RpcClient, RpcGroup, RpcSerialization, RpcServer } from "effect/rpc";

import { ModelProvider, ModelProviderError, ModelReply, ModelRequest } from "./provider.ts";

export class ModelRpcs extends RpcGroup.make(
  Rpc.make("complete", { payload: ModelRequest, success: ModelReply, error: ModelProviderError }),
) {}

/** `ModelProvider` over the {@linkcode serveRemoteProvider} server at `url`. */
export function layerRemoteProvider(url: string): Layer.Layer<ModelProvider> {
  return Layer.effect(
    ModelProvider,
    Effect.gen(function* () {
      const client = yield* RpcClient.make(ModelRpcs);
      return ModelProvider.of({
        complete: (request) =>
          client
            .complete(request)
            .pipe(
              Effect.catchTag("RpcClientError", (cause) =>
                Effect.fail(new ModelProviderError({ cause, retryable: true })),
              ),
            ),
      });
    }),
  ).pipe(
    Layer.provide(RpcClient.layerProtocolHttp({ url })),
    Layer.provide([FetchHttpClient.layer, RpcSerialization.layerJson]),
  );
}

const layerHandlers = ModelRpcs.toLayer(
  Effect.map(ModelProvider, (provider) => ModelRpcs.of({ complete: provider.complete })),
);

/**
 * Starts an RPC server for the `ModelProvider` of the context and returns its HTTP handler, for
 * {@linkcode layerRemoteProvider} clients.
 */
export const serveRemoteProvider: Effect.Effect<
  Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    never,
    Scope.Scope | HttpServerRequest.HttpServerRequest
  >,
  never,
  Scope.Scope | ModelProvider
> = RpcServer.toHttpEffect(ModelRpcs).pipe(
  Effect.provide([layerHandlers, RpcSerialization.layerJson]),
);
