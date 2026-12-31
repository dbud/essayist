import { useMemo } from "preact/hooks";

import { useMediaQuery } from "./useMediaQuery.ts";

/** A breakpoint in the static theme of tokens.css. */
type Breakpoint = "md";

/** Returns a signal, true from the breakpoint up, like the Tailwind variant of the same name. */
export function useBreakpoint(name: Breakpoint) {
  const query = useMemo(() => {
    if (import.meta.env.SSR) return "not all";
    const theme = getComputedStyle(document.documentElement);
    return `(width >= ${theme.getPropertyValue(`--breakpoint-${name}`)})`;
  }, [name]);
  return useMediaQuery(query);
}
