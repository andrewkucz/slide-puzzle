import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { handle } from "../server/api.ts";
import { memoryRedis } from "../server/memory-redis.ts";
import type { Redis } from "../server/redis.ts";
import type { Board, Claimed, Dealt } from "../server/types.ts";
import { addStep, deal, encodeReplay, type GameLog } from "../src/replay/replay.ts";
import { seededRandom } from "../src/replay/seed.ts";
import { solve } from "./solve.ts";

let redis: Redis;
beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  redis = memoryRedis();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const newPlayer = () => crypto.randomUUID() as string;

async function post(action: string, body: object = {}, headers: Record<string, string> = {}) {
  const response = await handle(
    new Request(`https://x.test/api/${action}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "x-real-ip": "1.1.1.1", ...headers },
    }),
    redis,
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const board = async (size: number | string = 4) => {
  const response = await handle(new Request(`https://x.test/api/leaderboard?size=${size}`), redis);
  return { status: response.status, body: (await response.json()) as Board };
};

const dealOne = async () => (await post("deal")).body as unknown as Dealt;

/** Plays a dealt 4 × 4 board in real (fake) time. `pace` is the average gap in ms. */
async function playGame(pace = 300) {
  const { id, seed } = await dealOne();
  const log: GameLog = { n: 4, seed, steps: [], dealtAt: Date.now() };
  const random = seededRandom(seed);
  vi.advanceTimersByTime(3000);
  await post("start", { id });
  const moves = solve(deal(4, seed));
  moves.forEach((pos, i) => {
    if (i) vi.advanceTimersByTime(pace * (0.5 + random()));
    addStep(log, pos, "tile", Date.now());
  });
  vi.advanceTimersByTime(150);
  return { id, log, replay: encodeReplay(log)! };
}

async function submit(pace: number, name: string, player = newPlayer(), headers = {}) {
  const { id, replay } = await playGame(pace);
  const finished = await post("finish", { id, replay, player });
  const claimed = await post("claim", { id, name, player }, headers);
  return { id, replay, player, finished, claimed };
}

describe("a real game", () => {
  test("gets on the board with its name and country", async () => {
    const { finished, claimed } = await submit(300, "AND", newPlayer(), {
      "x-vercel-ip-country": "CA",
    });
    expect(finished).toEqual({ status: 200, body: { place: 1 } });
    const { place, entries } = claimed.body as unknown as Claimed;
    expect(place).toBe(1);
    expect(entries).toEqual([{ name: "AND", country: "CA", time: expect.any(Number) }]);
    expect((await board()).body.entries).toEqual(entries);
    expect((await board(5)).body.entries).toEqual([]);
  });

  test("players keep only their best time", async () => {
    const player = newPlayer();
    await submit(400, "OLD", player);
    const slower = await submit(900, "BAD", player);
    expect(slower.finished.body).toEqual({ place: null });
    expect(slower.claimed.status).toBe(404);
    await submit(200, "NEW", player);
    expect((await board()).body.entries.map((e) => e.name)).toEqual(["NEW"]);
  });

  test("times are in order, and only the top ten can be claimed", async () => {
    for (let i = 0; i < 10; i++) {
      // A new network each time, to stay under the limit on new players.
      const headers = { "x-real-ip": `2.2.2.${i}` };
      const { claimed } = await submit(200 + ((i * 7) % 10) * 40, "ABC", newPlayer(), headers);
      expect(claimed.status).toBe(200);
    }
    const times = (await board()).body.entries.map((e) => e.time);
    expect(times).toHaveLength(10);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    const slow = await submit(3000, "ABC");
    expect(slow.finished.body).toEqual({ place: null });
    expect(slow.claimed.status).toBe(404);
  });
});

describe("cheating", () => {
  const unverified = { status: 422, body: { error: "unverified" } };

  test("a game counts once, and only if it was dealt here", async () => {
    const { id, replay, player } = await submit(300, "ABC");
    expect((await post("finish", { id, replay, player })).status).toBe(404);
    expect((await post("claim", { id, name: "ABC", player })).status).toBe(404);
    const made = crypto.randomUUID();
    await post("start", { id: made });
    expect((await post("finish", { id: made, replay, player })).status).toBe(404);
  });

  test("someone else's replay doesn't fit another board", async () => {
    const { replay } = await playGame();
    const other = await playGame();
    expect(await post("finish", { id: other.id, replay, player: newPlayer() })).toEqual(unverified);
  });

  test("moves can't be sped up after playing", async () => {
    const { id, log } = await playGame(900);
    const [first] = log.steps;
    for (const s of log.steps) s.at = first.at + Math.round((s.at - first.at) / 3);
    const replay = encodeReplay(log);
    expect(await post("finish", { id, replay, player: newPlayer() })).toEqual(unverified);
  });

  test("a solution can't be sent without waiting out its time", async () => {
    const { id, seed } = await dealOne();
    const log: GameLog = { n: 4, seed, steps: [], dealtAt: Date.now() };
    const random = seededRandom(seed);
    let now = Date.now();
    for (const pos of solve(deal(4, seed)))
      addStep(log, pos, "tile", (now += 100 + random() * 300));
    await post("start", { id });
    const replay = encodeReplay(log);
    expect(await post("finish", { id, replay, player: newPlayer() })).toEqual(unverified);
  });

  test("a game with no start isn't ranked", async () => {
    const { id, seed } = await dealOne();
    const log: GameLog = { n: 4, seed, steps: [], dealtAt: Date.now() };
    for (const pos of solve(deal(4, seed))) addStep(log, pos, "tile", Date.now());
    const replay = encodeReplay(log);
    expect((await post("finish", { id, replay, player: newPlayer() })).status).toBe(404);
  });

  test("bot-like speed is turned away", async () => {
    const { id, replay } = await playGame(30);
    expect(await post("finish", { id, replay, player: newPlayer() })).toEqual(unverified);
  });

  test("one network can only add a few players a day", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await submit(300, "ABC")).claimed.status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  test("boards can't be farmed", async () => {
    let status = 200;
    for (let i = 0; i < 61; i++) ({ status } = await post("deal"));
    expect(status).toBe(429);
    vi.advanceTimersByTime(600_000);
    expect((await post("deal")).status).toBe(200);
  });
});

describe("input", () => {
  test("names are three capitals or digits, and a bad one can be retried", async () => {
    const { id, replay } = await playGame();
    const player = newPlayer();
    await post("finish", { id, replay, player });
    for (const name of [
      "AB",
      "ABCD",
      "abc",
      "a1c",
      "A 1",
      "A1-",
      "ÀBC",
      "１２３",
      "ABC\n",
      "",
      "<b>",
      null,
      5,
      123,
      ["ABC"],
    ]) {
      expect((await post("claim", { id, name, player })).status).toBe(400);
    }
    expect((await board()).body.entries).toEqual([]);
    expect((await post("claim", { id, name: "A1C", player })).status).toBe(200);
  });

  test("a name can be all digits", async () => {
    const { claimed } = await submit(300, "007");
    expect(claimed.status).toBe(200);
    expect((await board()).body.entries.map((e) => e.name)).toEqual(["007"]);
  });

  test("junk is refused", async () => {
    const id = crypto.randomUUID();
    expect((await post("finish", { id })).status).toBe(400);
    expect((await post("finish", { id: "x", player: id })).status).toBe(400);
    expect((await post("nope", { id, player: id })).status).toBe(404);
    expect((await board("7")).status).toBe(400);
  });

  test("player ids and replays are never given out", async () => {
    const { player, replay } = await submit(300, "ABC");
    const text = JSON.stringify((await board()).body);
    expect(text).not.toContain(player);
    expect(text).not.toContain(replay);
  });

  test("a database failure is reported, not thrown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    redis = () => Promise.reject(new Error("down"));
    expect((await post("deal")).status).toBe(503);
  });
});
