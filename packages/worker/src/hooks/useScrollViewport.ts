import type { Signal } from "@preact/signals";
import { useCallback, useEffect, useRef } from "preact/hooks";

export type ScrollContainerRef = { current: HTMLDivElement | null };

/**
 * Tracks a scroll container's `scrollTop` and `clientHeight` in pixels and its `clientWidth` in rem
 * into the given signals, used to derive offscreen-sidenote ghosts and the sidenote layout mode.
 * Scroll events are coalesced via requestAnimationFrame. Returns a ref to attach to the scroll
 * container.
 */
export function useScrollViewport(
  scrollTop: Signal<number>,
  viewportHeight: Signal<number>,
  viewportWidthRem: Signal<number>,
): ScrollContainerRef {
  const ref = useRef<HTMLDivElement>(null);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    scrollTop.value = el.scrollTop;
    viewportHeight.value = el.clientHeight;
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    viewportWidthRem.value = el.clientWidth / rem;
  }, [scrollTop, viewportHeight, viewportWidthRem]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        update();
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [update]);

  return ref;
}
