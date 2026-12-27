import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { ShuffleLimit } from "../src/shuffle-limit.ts";

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

function used(times: number): ShuffleLimit {
  const limit = new ShuffleLimit();
  for (let i = 0; i < times; i++) limit.use(4);
  return limit;
}

test("allows three in a row, then one every ten seconds", () => {
  expect(used(2).wait(4)).toBe(0);
  const limit = used(3);
  expect(limit.wait(4)).toBe(10_000);
  vi.advanceTimersByTime(10_000);
  expect(limit.wait(4)).toBe(0);
  limit.use(4);
  expect(limit.wait(4)).toBe(10_000);
});

test("the full allowance comes back after a break", () => {
  const limit = used(3);
  vi.advanceTimersByTime(30_000);
  limit.use(4);
  limit.use(4);
  expect(limit.wait(4)).toBe(0);
});

test("sizes don't affect each other", () => {
  expect(used(3).wait(5)).toBe(0);
});

test("a reset gives the allowance back", () => {
  const limit = used(3);
  limit.reset(4);
  expect(limit.wait(4)).toBe(0);
});

test("moving the clock back never adds to the wait", () => {
  const limit = used(3);
  vi.setSystemTime(0);
  expect(limit.wait(4)).toBe(10_000);
});
