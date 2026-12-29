import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { formatCount, formatDateTime, formatRelativeTime } from "./format.ts";

test("formatCount -- locale number with pluralized noun", () => {
  assertEquals(formatCount(1, "word"), "1 word");
  assertEquals(formatCount(0, "file"), "0 files");
  assertEquals(formatCount(1234, "word"), `${(1234).toLocaleString()} words`);
  assertEquals(formatCount(1, "entry", "entries"), "1 entry");
});

test("formatRelativeTime -- recent times are just now", () => {
  const now = Date.now();
  assertEquals(formatRelativeTime(now - 5_000, now), "just now");
  assertEquals(formatRelativeTime(now - 59_000, now), "just now");
});

test("formatRelativeTime -- minutes, hours, days", () => {
  const now = Date.now();
  assertEquals(formatRelativeTime(now - 60_000, now), "1 minute ago");
  assertEquals(formatRelativeTime(now - 120_000, now), "2 minutes ago");
  assertEquals(formatRelativeTime(now - 3 * 3_600_000, now), "about 3 hours ago");
  assertEquals(formatRelativeTime(now - 48 * 3_600_000, now), "2 days ago");
});

test("formatDateTime -- relative day, 12-hour clock", () => {
  const at = (time: string) =>
    formatDateTime(Date.parse(time), "UTC", Date.parse("2026-09-17T17:49:00Z"));
  assertEquals(at("2026-09-17T09:49:00Z"), "today, 9:49 am");
  assertEquals(at("2026-09-17T00:05:00Z"), "today, 12:05 am");
  assertEquals(at("2026-09-16T23:05:00Z"), "yesterday, 11:05 pm");
  assertEquals(at("2026-09-06T14:31:00Z"), "Sep 6, 2026, 2:31 pm");
});

test("formatDateTime -- the clock and the day follow the time zone", () => {
  const at = (timeZone: string) =>
    formatDateTime(
      Date.parse("2026-07-29T02:30:00Z"),
      timeZone,
      Date.parse("2026-07-29T15:00:00Z"),
    );
  assertEquals(at("UTC"), "today, 2:30 am");
  assertEquals(at("Europe/London"), "today, 3:30 am");
  assertEquals(at("America/New_York"), "yesterday, 10:30 pm");
});
