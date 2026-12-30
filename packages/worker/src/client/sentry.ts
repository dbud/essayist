let started = false;

/** Sets up Sentry from the meta tags of the page, on the first call only. */
export function setupSentry(): void {
  if (started) return;
  started = true;
  const meta = document.querySelector<HTMLMetaElement>("meta[name='sentry-dsn']");
  void import("@sentry/browser").then((Sentry) => {
    Sentry.init({
      dsn: meta?.content,
      environment: meta?.dataset.environment,
      release: meta?.dataset.release,
    });
  });
}
