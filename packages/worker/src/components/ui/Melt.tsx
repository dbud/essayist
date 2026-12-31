import { signal } from "@preact/signals";
import type { ComponentChildren, RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import { attachMelt } from "#/melt/attach.ts";
import { MELT_ROOT } from "#/melt/discover.ts";

/** Turns the melt canvas on or off for the whole page. */
export const meltEnabled = signal(true);

/** Outlines the measured box of every shape on the melt canvas. */
export const meltDebug = signal(false);

interface MeltProps {
  class?: string;
  ref?: RefObject<HTMLDivElement | null>;
  /** The scroll container around the root. The canvas draws only shapes near its visible part. */
  scroller?: RefObject<HTMLDivElement | null>;
  children: ComponentChildren;
}

/** The root of a melt group. Its shapes, and the groups inside it, are drawn on a canvas behind
    its content. */
export default function Melt({ class: extra, ref, scroller, children }: MeltProps) {
  const own = useRef<HTMLDivElement>(null);
  const root = ref ?? own;
  const enabled = meltEnabled.value;
  const debug = meltDebug.value;

  useLayoutEffect(() => {
    const node = root.current;
    if (node === null) return;
    return enabled ? attachMelt(node, { debug, scroller: scroller?.current ?? null }) : undefined;
  }, [enabled, debug, root, scroller]);

  return (
    <div ref={root} class={extra === undefined ? MELT_ROOT : `${MELT_ROOT} ${extra}`}>
      {children}
    </div>
  );
}
