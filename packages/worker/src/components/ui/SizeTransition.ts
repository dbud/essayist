import { type ReadonlySignal, signal } from "@preact/signals";
import { createContext } from "preact";

// True while an enclosing element animates its size towards the natural size of its content, as
// Swap does. Sizes measured inside the element during that time are not final.
export const SizeTransition = createContext<ReadonlySignal<boolean>>(signal(false));
