/** Sets up Sentry from the meta tags of the page. Boot calls it before anything else. */
export function setupSentry(): void {
  const meta = document.querySelector<HTMLMetaElement>("meta[name='sentry-dsn']");
  void import("@sentry/browser").then((Sentry) => {
    Sentry.init({
      dsn: meta?.content,
      environment: meta?.dataset.environment,
      release: meta?.dataset.release,
    });
  });
}
