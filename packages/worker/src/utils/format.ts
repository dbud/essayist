import { tz } from "@date-fns/tz";
import { pluralize } from "@essayist/core";
import { format, formatDistance, isSameDay, subDays } from "date-fns";

export { pluralize };

// Locale-formatted count with a pluralized noun: "1 word", "1,234 words".
export function formatCount(count: number, singular: string, plural?: string) {
  return `${count.toLocaleString()} ${pluralize(count, singular, plural)}`;
}

// Human friendly past time: "just now", "2 minutes ago", "3 days ago". `now` is injectable for
// tests.
export function formatRelativeTime(ts: number, now: number = Date.now()) {
  if (now - ts < 60_000) return "just now";
  return formatDistance(ts, now, { addSuffix: true });
}

// Formats a time in a time zone, as a relative day and a 12-hour clock. `now` is injectable for
// tests.
export function formatDateTime(ts: number, timeZone: string, now: number = Date.now()) {
  const inZone = { in: tz(timeZone) };
  const day = isSameDay(ts, now, inZone)
    ? "today"
    : isSameDay(ts, subDays(now, 1, inZone), inZone)
      ? "yesterday"
      : format(ts, "MMM d, yyyy", inZone);
  return `${day}, ${format(ts, "h:mm a", inZone).toLowerCase()}`;
}
