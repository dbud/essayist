/** Returns the standard name of a time zone, or `undefined` for an unknown one. */
export function parseTimeZone(name: unknown): string | undefined {
  if (typeof name !== "string") return undefined;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}
