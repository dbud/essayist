import { expect, test } from "vitest";

import { createMotionScale, MOTION_SCALE } from "./resolutionScale.ts";

const button = { width: 100, height: 50 };
const menu = { width: 600, height: 900 };
const larger = { width: 610, height: 910 };

test("a large frame that changes size is drawn at the low scale until it stops", () => {
  const scale = createMotionScale();
  expect(scale(button, 2, false, 0)).toBe(1);
  expect(scale(menu, 2, true, 10)).toBe(MOTION_SCALE);
  expect(scale(larger, 2, true, 20)).toBe(MOTION_SCALE);
  expect(scale(larger, 2, false, 30)).toBe(1);
});

test("the low scale lasts through a short pause but not a long one", () => {
  const scale = createMotionScale();
  scale(button, 2, false, 0);
  scale(menu, 2, true, 10);
  expect(scale(menu, 2, true, 100)).toBe(MOTION_SCALE);
  expect(scale(menu, 2, true, 500)).toBe(1);
});

test("a menu that closes stays at the low scale while it gets small", () => {
  const scale = createMotionScale();
  scale(larger, 2, false, 0);
  expect(scale(menu, 2, true, 10)).toBe(MOTION_SCALE);
  expect(scale(button, 2, true, 20)).toBe(MOTION_SCALE);
  expect(scale(button, 2, false, 30)).toBe(1);
});

test("motion without a change of size, and small frames, stay sharp", () => {
  const scale = createMotionScale();
  scale(menu, 2, false, 0);
  expect(scale(menu, 2, true, 10)).toBe(1);
  const small = createMotionScale();
  small(button, 2, false, 0);
  expect(small({ width: 110, height: 60 }, 2, true, 10)).toBe(1);
});
