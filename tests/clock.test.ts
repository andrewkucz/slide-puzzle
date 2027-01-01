import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { formatSeconds, formatTime, GameClock } from "../src/clock.ts";

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

test("counts from the first start until stopped", () => {
  const clock = new GameClock();
  vi.setSystemTime(1_005_000);
  expect(clock.elapsed).toBe(0);
  clock.start();
  vi.setSystemTime(1_008_000);
  clock.start();
  expect(clock.elapsed).toBe(3000);
  clock.stop();
  vi.setSystemTime(1_020_000);
  expect(clock.elapsed).toBe(3000);
});

test("a clock rebuilt later includes the time in between", () => {
  const clock = new GameClock();
  clock.start();
  vi.setSystemTime(1_000_000 + 7_200_000);
  expect(new GameClock(clock.startedAt).elapsed).toBe(7_200_000);
});

test("formats times", () => {
  expect([0, 83_456, 3_599_999, 3_683_456, 90_000_000].map(formatTime)).toEqual([
    "0:00.0",
    "1:23.4",
    "59:59.9",
    "1:01:23",
    "25:00:00",
  ]);
});

test("formats times in whole seconds", () => {
  expect([0, 83_999, 3_683_456].map(formatSeconds)).toEqual(["0:00", "1:23", "1:01:23"]);
});
