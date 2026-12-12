/**
 * Reports an error that the page recovers from, to the console and to Sentry, tagged with the
 * feature it happened in.
 */
export function reportError(error: unknown, feature: string): void {
  console.error(`[${feature}]`, error);
  if (import.meta.env.SSR) return;
  void import("@sentry/browser").then((Sentry) =>
    Sentry.captureException(error, { tags: { feature } }),
  );
}
