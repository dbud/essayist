import type { Schema } from "effect";

import { ESSAY } from "./document.ts";

/** Binding of a name in a template. */
export type Binding =
  /** Artifacts of the node, at render time. */
  | { readonly kind: "upstream"; readonly nodeId: string }
  /** Data fixed at compile time. */
  | { readonly kind: "constant"; readonly value: Schema.Json }
  /** Run-time data of the step. */
  | { readonly kind: "local" };

export type Scope = Readonly<Record<string, Binding>>;

export const upstream = (nodeId: string): Binding => ({ kind: "upstream", nodeId });

export const constant = (value: Schema.Json): Binding => ({ kind: "constant", value });

export const local = (): Binding => ({ kind: "local" });

/** Bindings for every template of every step. */
export const RUN_SCOPE: Scope = { [ESSAY]: upstream(ESSAY) };

/** Bindings of a repair prompt, beside those of its step. */
export const REPAIR_SCOPE: Scope = { rejected: local() };
