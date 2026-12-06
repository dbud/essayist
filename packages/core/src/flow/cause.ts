import { Cause, Result } from "effect";

export function describe(cause: Cause.Cause<unknown>): string {
  const error = Cause.findError(cause);
  if (Result.isSuccess(error)) return asMessage(error.success);
  const defect = Cause.findDefect(cause);
  if (Result.isSuccess(defect)) return asMessage(defect.success);
  return "interrupted";
}

export function asMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}
