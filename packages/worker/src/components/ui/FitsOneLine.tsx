import { useSignal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useContext, useLayoutEffect, useRef } from "preact/hooks";

import { SizeTransition } from "./SizeTransition.ts";

interface FitsOneLineProps {
  readonly children: (fits: boolean) => ComponentChildren;
}

// Renders `children(true)` if the content fits on one line, otherwise `children(false)`. It also
// renders an invisible copy of `children(true)` that never wraps, in the same grid cell. The copy
// sets the width the cell needs. If the cell is narrower than the copy, the content doesn't fit.
export default function FitsOneLine({ children }: FitsOneLineProps) {
  const cell = useRef<HTMLSpanElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const fits = useSignal(true);
  const resizing = useContext(SizeTransition);

  useLayoutEffect(() => {
    const cellNode = cell.current;
    const copyNode = copy.current;
    if (cellNode === null || copyNode === null) return;
    const observer = new ResizeObserver(() => {
      fits.value = copyNode.offsetWidth <= cellNode.clientWidth;
    });
    observer.observe(cellNode);
    observer.observe(copyNode);
    return () => observer.disconnect();
  }, []);

  return (
    <span ref={cell} class="grid min-w-0 grid-cols-1 *:col-start-1 *:row-start-1">
      <span ref={copy} class="invisible w-max whitespace-nowrap" aria-hidden="true">
        {children(true)}
      </span>
      {/* During a size transition the measured width is not final. The transition ends at the
      natural width of the content, where it fits on one line. */}
      <span class="min-w-0">{children(resizing.value || fits.value)}</span>
    </span>
  );
}
