export const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Checks the condition immediately and on every frame after it, until it is true. Rejects with an
 * AbortError when aborted.
 */
export async function framesUntil(condition: () => boolean, abortSignal: AbortSignal) {
  abortSignal.throwIfAborted();
  while (!condition()) {
    await nextFrame();
    abortSignal.throwIfAborted();
  }
}
