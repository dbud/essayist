import { captureException } from "@sentry/cloudflare";
import { ErrorReporter, Record, References } from "effect";

/** Sends reported errors to Sentry, tagged with the log annotations, such as the id of the run. */
export const layerSentry = ErrorReporter.layer([
  ErrorReporter.make(({ error, severity, fiber }) =>
    captureException(error, {
      // an error that sets no severity has `Info`
      level: severity === "Warn" ? "warning" : "error",
      tags: Record.map(fiber.getRef(References.CurrentLogAnnotations), String),
    }),
  ),
]);
