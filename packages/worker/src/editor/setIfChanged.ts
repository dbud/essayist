import type { Signal } from "@preact/signals";
import { equal } from "@std/assert/equal";

// Guard signal writes with deep equality so subscribers re-fire only on real changes. The check
// never subscribes, so it's safe during a render.
export function setIfChanged<T>(signal: Signal<T>, newValue: T): void {
  if (!equal(signal.peek(), newValue)) signal.value = newValue;
}
