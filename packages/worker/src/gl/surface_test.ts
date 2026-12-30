import { expect, test } from "vitest";

import { grownSide } from "./surface.ts";

test("a side stays while the frame fits", () => {
  expect(grownSide(2048, 2048)).toBe(2048);
  expect(grownSide(2048, 10)).toBe(2048);
});

test("a side grows in steps, scaled with the surface", () => {
  expect(grownSide(2048, 2049)).toBe(2560);
  expect(grownSide(512, 513, 0.25)).toBe(640);
});
