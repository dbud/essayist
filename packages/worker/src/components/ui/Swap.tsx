import { assert } from "@std/assert";
import { cloneElement, isValidElement, type HTMLAttributes, type VNode } from "preact";

import { useSwap } from "#/hooks/useSwap.ts";

import { SizeTransition } from "./SizeTransition.ts";

interface SwapProps {
  /** The condition the swap fires on; changing it swaps the children. */
  on: string | number | null | undefined;
  /** A single host element: the slot attaches the swap ref and marks it. */
  children: VNode;
}

/** Slot-style swap: takes the host element as its child, merges the swap ref
    and the swap class onto it, and adds no box of its own. Decorate static
    children of the host with data-static so only the changing parts are animated. */
export default function Swap({ on, children }: SwapProps) {
  const { ref, render, resizing } = useSwap(on);
  assert(isValidElement(children), "Swap expects a single host element as its child");
  const host = children as VNode<HTMLAttributes<HTMLElement>>;
  const swapped = cloneElement(host, {
    ref: (node: HTMLElement | null) => {
      ref.current = node;
      if (typeof host.ref === "function") host.ref(node);
      else if (host.ref) host.ref.current = node;
    },
    class: [host.props.class, "swap"].filter((value) => typeof value === "string").join(" "),
    children: render(host.props.children),
  });
  return <SizeTransition.Provider value={resizing}>{swapped}</SizeTransition.Provider>;
}
