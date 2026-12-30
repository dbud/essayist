/**
 * Returns a safe same-origin path to redirect to after sign-in, or `/` if the given value is
 * missing or unsafe. Rejects URLs that lead to another site, the login page itself, and OAuth
 * routes (post-login redirect loops).
 */
export function safeNext(next: string | null): string {
  if (!next?.startsWith("/") || leavesSite(next)) return "/";
  if (next === "/login" || next.startsWith("/oauth/")) return "/";
  return next;
}

/** Resolves the path as a browser does, which reads `/\` like `//` and skips tabs. */
function leavesSite(path: string): boolean {
  const base = "http://localhost";
  return URL.parse(path, base)?.origin !== base;
}
