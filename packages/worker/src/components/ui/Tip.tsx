import type { ComponentChildren } from "preact";
import { useId, useLayoutEffect, useRef } from "preact/hooks";

interface TipProps {
  /** Grows towards the start of the line, for buttons near the end edge of the window. */
  end?: boolean;
  /** Grows from the top edge of the button. */
  up?: boolean | undefined;
  children: ComponentChildren;
}

/**
 * A card with an explanation of a button. It grows from the bottom edge of the button, or from the
 * top edge with `up`, on hover or keyboard focus, and the two melt into a single shape. The button
 * has to be a direct child of a `Melt`.
 */
export default function Tip({ end = false, up = false, children }: TipProps) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const button = ref.current?.parentElement;
    button?.setAttribute("aria-describedby", id);
    return () => button?.removeAttribute("aria-describedby");
  }, [id]);

  // aria-hidden keeps the text out of the accessible name of the button, but not its description
  return (
    <>
      {!up && <span class="tip-neck" aria-hidden="true" data-static />}
      <span
        ref={ref}
        class={`tip ${end ? "tip--end" : ""} ${up ? "tip--up" : ""}`}
        aria-hidden="true"
        data-static
      >
        <span id={id} role="tooltip" class="tip-text">
          {children}
        </span>
      </span>
    </>
  );
}
