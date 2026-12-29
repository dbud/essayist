import { expect, test } from "vitest";

import { parseTimeZone } from "./timeZone.ts";

test.each(["Europe/London", "UTC"])("parseTimeZone -- accepts %s", (name) => {
  expect(parseTimeZone(name)).toBe(name);
});

test.each(["Etc/Unknown", "", undefined, 5])("parseTimeZone -- rejects %j", (name) => {
  expect(parseTimeZone(name)).toBeUndefined();
});
