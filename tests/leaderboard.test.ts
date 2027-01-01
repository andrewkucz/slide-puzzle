import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { Board } from "../server/types.ts";

const board = (name: string): Board => ({ entries: [{ name, country: null, time: 1000 }] });
const fetched = vi.fn<(url: string) => Promise<Response>>();

let api: typeof import("../src/leaderboard/api.ts");

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  vi.stubGlobal("fetch", fetched.mockReset());
  vi.resetModules();
  api = await import("../src/leaderboard/api.ts");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a leaderboard loaded ahead is used when opened", async () => {
  fetched.mockImplementation(async () => Response.json(board("AAA")));
  const ahead = api.loadBoard(4);
  expect(api.latestBoard(4)).toBeUndefined();
  expect(api.loadBoard(4)).toBe(ahead);
  await ahead;
  expect(api.latestBoard(4)).toEqual(board("AAA"));
  expect(fetched).toHaveBeenCalledTimes(1);
  await api.loadBoard(5);
  expect(fetched).toHaveBeenCalledTimes(2);
});

test("an old leaderboard stays up while a newer one loads", async () => {
  fetched.mockImplementationOnce(async () => Response.json(board("OLD")));
  await api.loadBoard(4);
  vi.advanceTimersByTime(31_000);
  fetched.mockImplementationOnce(async () => Response.json(board("NEW")));
  const newer = api.loadBoard(4);
  expect(api.latestBoard(4)).toEqual(board("OLD"));
  await newer;
  expect(api.latestBoard(4)).toEqual(board("NEW"));
});

test("a failed load is tried again", async () => {
  fetched.mockRejectedValueOnce(new Error("offline"));
  expect((await api.loadBoard(4)).ok).toBe(false);
  fetched.mockImplementationOnce(async () => Response.json(board("AAA")));
  expect((await api.loadBoard(4)).ok).toBe(true);
});

test("a claimed place isn't replaced by a load that began before it", async () => {
  fetched.mockImplementationOnce(async () => Response.json(board("OLD")));
  const before = api.loadBoard(4);
  api.keepBoard(4, board("NEW"));
  await before;
  expect(api.latestBoard(4)).toEqual(board("NEW"));
});
