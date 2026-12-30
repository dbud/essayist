import { expect, test } from "vitest";

import { createResolutionScale, MOVING_RESOLUTION } from "./resolutionScale.ts";

const button = { width: 100, height: 50 };
const menu = { width: 600, height: 900 };
const larger = { width: 610, height: 910 };

test("a large frame that changes size is drawn at the low resolution until it stops", () => {
  const scale = createResolutionScale();
  expect(scale(button, 2, false, 0)).toBe(1);
  expect(scale(menu, 2, true, 10)).toBe(MOVING_RESOLUTION);
  expect(scale(larger, 2, true, 20)).toBe(MOVING_RESOLUTION);
  expect(scale(larger, 2, false, 30)).toBe(1);
});

test("the low resolution lasts through a short pause but not a long one", () => {
  const scale = createResolutionScale();
  scale(button, 2, false, 0);
  scale(menu, 2, true, 10);
  expect(scale(menu, 2, true, 100)).toBe(MOVING_RESOLUTION);
  expect(scale(menu, 2, true, 500)).toBe(1);
});

test("a menu that closes stays at the low resolution while it gets small", () => {
  const scale = createResolutionScale();
  scale(larger, 2, false, 0);
  expect(scale(menu, 2, true, 10)).toBe(MOVING_RESOLUTION);
  expect(scale(button, 2, true, 20)).toBe(MOVING_RESOLUTION);
  expect(scale(button, 2, false, 30)).toBe(1);
});

test("motion without a change of size, and small frames, stay sharp", () => {
  const scale = createResolutionScale();
  scale(menu, 2, false, 0);
  expect(scale(menu, 2, true, 10)).toBe(1);
  const small = createResolutionScale();
  small(button, 2, false, 0);
  expect(small({ width: 110, height: 60 }, 2, true, 10)).toBe(1);
});
