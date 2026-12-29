import { type ReadonlySignal, signal } from "@preact/signals";

import { reportError } from "#/utils/reportError.ts";

/** `loading` lasts until the first load ends; `unavailable` follows a failed load or a loss. */
export type ResourceState<T> =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: T }
  | { readonly status: "unavailable" };

/** A value loaded asynchronously from an input, and disposed of later. */
export interface Resource<I, T> {
  readonly state: ReadonlySignal<ResourceState<T>>;
  /** Starts to load the value. An unavailable resource stays unavailable until it is ready. */
  load(input: I): void;
  /** Disposes of the value or aborts its load, and returns to `loading`. */
  unload(): void;
  /** Drops the value without disposing of it, or aborts its load. */
  markUnavailable(): void;
}

export interface ResourceOptions<I, T> {
  /** The name of the feature in error reports. */
  readonly name: string;
  /** Returns null if the value isn't supported here. Unlike an error, this isn't reported. */
  readonly load: (input: I, abortSignal: AbortSignal) => Promise<T | null>;
  readonly dispose: (value: T, input: I) => void;
}

const LOADING = { status: "loading" } as const;
const UNAVAILABLE = { status: "unavailable" } as const;

export function createResource<I, T>({
  name,
  load,
  dispose,
}: ResourceOptions<I, T>): Resource<I, T> {
  const state = signal<ResourceState<T>>(LOADING);
  let latestLoad: { readonly input: I; readonly controller: AbortController } | null = null;

  async function loadOrReport(input: I, abortSignal: AbortSignal): Promise<T | null> {
    try {
      return await load(input, abortSignal);
    } catch (error) {
      if (!abortSignal.aborted) reportError(error, name);
      return null;
    }
  }

  async function startLoad(input: I) {
    const controller = new AbortController();
    latestLoad = { input, controller };
    const value = await loadOrReport(input, controller.signal);
    if (!controller.signal.aborted) {
      state.value = value === null ? UNAVAILABLE : { status: "ready", value };
    } else if (value !== null) {
      dispose(value, input);
    }
  }

  function unload() {
    const previous = state.peek();
    state.value = LOADING;
    latestLoad?.controller.abort();
    if (latestLoad !== null && previous.status === "ready")
      dispose(previous.value, latestLoad.input);
    latestLoad = null;
  }

  return {
    state,
    load(input) {
      if (state.peek().status === "ready") unload();
      latestLoad?.controller.abort();
      void startLoad(input);
    },
    unload,
    markUnavailable() {
      latestLoad?.controller.abort();
      latestLoad = null;
      state.value = UNAVAILABLE;
    },
  };
}
