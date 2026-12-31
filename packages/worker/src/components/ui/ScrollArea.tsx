import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import Melt from "./Melt.tsx";

interface ScrollAreaProps {
  /** Scrolls to the elements with aria-current when it turns true. */
  readonly revealCurrent?: boolean;
  readonly children: ComponentChildren;
}

/** A vertical scroll container for melt shapes. */
export default function ScrollArea({ revealCurrent = false, children }: ScrollAreaProps) {
  const scroller = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!revealCurrent) return;
    const current = scroller.current?.querySelectorAll("[aria-current]");
    current?.forEach((element) => element.scrollIntoView({ block: "nearest" }));
  }, [revealCurrent]);

  return (
    <div ref={scroller} class="scroll-area">
      <Melt class="scroll-area-content" scroller={scroller}>
        {children}
      </Melt>
    </div>
  );
}
