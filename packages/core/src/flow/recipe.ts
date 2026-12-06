import { Effect, Exit, Schema } from "effect";

import { describeCause } from "#/errors.ts";

import { type FlowGraph, FlowGraphError, type FlowNodeOf, type FlowTypes } from "./types.ts";

/** Settings are checked before expanding. */
export interface RecipeDef<T extends FlowTypes, P = unknown, C = unknown> {
  readonly settings: Schema.Codec<P, Schema.Json>;
  /** Returns the unit's nodes and its terminal, the node that holds the unit's result. Any later
   * unit that takes this unit as an input depends on the terminal. In `unit.inputs`, each input
   * unit is already replaced by its terminal. */
  expand(unit: UnitOf<P>, context: C): { nodes: FlowNodeOf<T>[]; terminal: string };
}

export interface UnitOf<P> {
  readonly id: string;
  readonly inputs: readonly string[];
  readonly settings: P;
}

export function recipe<T extends FlowTypes, C>() {
  return <P>(def: RecipeDef<T, P, C>): RecipeDef<T, P, C> => def;
}

/** `inputs` are ids of earlier units. */
export interface UnitSpec {
  readonly id: string;
  readonly recipe: string;
  readonly inputs: readonly string[];
  readonly settings: unknown;
}

export interface BuiltGraph<T extends FlowTypes> {
  readonly graph: FlowGraph<T>;
  /** Node ids per unit, in unit order. */
  readonly units: ReadonlyMap<string, readonly string[]>;
}

/** `base` nodes come before any unit, such as a source. */
export function buildGraph<T extends FlowTypes, C>(
  recipes: Readonly<Record<string, RecipeDef<T, unknown, C>>>,
  units: readonly UnitSpec[],
  context: C,
  base: readonly FlowNodeOf<T>[] = [],
): Effect.Effect<BuiltGraph<T>, FlowGraphError> {
  return Effect.gen(function* () {
    const fail = (reason: string) => Effect.fail(new FlowGraphError({ reason }));
    const nodes = [...base];
    const ids = new Set(base.map((node) => node.id));
    // Unit id to terminal node. A unit can expand into several nodes, and only its terminal holds
    // the result, such as the collect node of a mark unit. A unit that names another unit as an
    // input depends on that unit's terminal.
    const terminals = new Map<string, string>();
    const unitNodes = new Map<string, readonly string[]>();

    for (const unit of units) {
      if (terminals.has(unit.id)) {
        return yield* fail(`duplicate unit id "${unit.id}"`);
      }
      const def = recipes[unit.recipe];
      if (def === undefined) {
        return yield* fail(`unit "${unit.id}" has unknown recipe "${unit.recipe}"`);
      }
      // Checked against the type side, then passed on as given: a decoded copy would turn class
      // instances into plain objects.
      const checked = Schema.decodeUnknownExit(Schema.toType(def.settings))(unit.settings);
      if (Exit.isFailure(checked)) {
        return yield* fail(
          `unit "${unit.id}" has invalid settings: ${describeCause(checked.cause)}`,
        );
      }
      const inputs: string[] = [];
      for (const input of unit.inputs) {
        const terminal = terminals.get(input);
        if (terminal === undefined) {
          return yield* fail(
            `unit "${unit.id}" receives from "${input}", which is not an earlier unit`,
          );
        }
        inputs.push(terminal);
      }

      const expanded = def.expand({ id: unit.id, inputs, settings: unit.settings }, context);
      for (const node of expanded.nodes) {
        if (ids.has(node.id)) {
          return yield* fail(`unit "${unit.id}" repeats node id "${node.id}"`);
        }
        ids.add(node.id);
      }
      if (!expanded.nodes.some((node) => node.id === expanded.terminal)) {
        return yield* fail(
          `unit "${unit.id}" has terminal "${expanded.terminal}" outside its nodes`,
        );
      }
      nodes.push(...expanded.nodes);
      terminals.set(unit.id, expanded.terminal);
      unitNodes.set(
        unit.id,
        expanded.nodes.map((node) => node.id),
      );
    }
    return { graph: { nodes }, units: unitNodes };
  });
}
