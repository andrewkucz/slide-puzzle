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

async function submit(pace: number, name: string, headers = {}) {
  const { id, replay } = await playGame(pace);
  const finished = await post("finish", { id, replay });
  const claimed = await post("claim", { id, name }, headers);
  return { id, replay, finished, claimed };
}

describe("a real game", () => {
  test("gets on the board with its name and country", async () => {
    const { finished, claimed } = await submit(300, "AND", {
      "x-vercel-ip-country": "CA",
    });
    expect(finished).toEqual({ status: 200, body: { place: 1 } });
    const { place, entries } = claimed.body as unknown as Claimed;
    expect(place).toBe(1);
    expect(entries).toEqual([{ name: "AND", country: "CA", time: expect.any(Number) }]);
    expect((await board()).body.entries).toEqual(entries);
    expect((await board(5)).body.entries).toEqual([]);
  });

  test("one person can be on the board any number of times", async () => {
    for (let i = 0; i < 6; i++) expect((await submit(300, "ABC")).claimed.status).toBe(200);
    expect((await board()).body.entries.map((e) => e.name)).toEqual(Array(6).fill("ABC"));
  });

  test("a time below the top ten still gets its rank", async () => {
    for (let i = 0; i < 10; i++) await submit(200 + ((i * 7) % 10) * 40, "ABC");
    const top = (await board()).body.entries;
    const times = top.map((e) => e.time);
    expect(times).toHaveLength(10);
    expect(times).toEqual(times.toSorted((a, b) => a - b));

    const slow = await submit(3000, "SLO");
    expect(slow.finished.body).toEqual({ place: 11 });
    expect(slow.claimed.body).toEqual({
      place: 11,
      entry: { name: "SLO", country: null, time: expect.any(Number) },
      entries: top,
    });
    expect((await submit(20_000, "ZZZ")).claimed.body.place).toBe(12);
    expect((await board()).body.entries).toEqual(top);
  });

  test("details are only kept for the top hundred, but every time counts", async () => {
    const fill = async (score: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const entry = JSON.stringify({ name: "ABC", country: null, time: score + i });
        await redis(["ZADD", "board:4", score + i, `m${i}`], ["HSET", "entries:4", `m${i}`, entry]);
      }
    };
    await fill(1, 100);
    const last = await submit(300, "LST");
    expect(last.claimed.body).toMatchObject({ place: 101, entry: { name: "LST" } });
    expect((await redis(["HMGET", "entries:4", last.id, "m99"]))[0]).toEqual([
      null,
      expect.any(String),
    ]);

    redis = memoryRedis();
    await fill(1e9, 100);
    const first = await submit(300, "TOP");
    expect(first.claimed.body.place).toBe(1);
    expect((await redis(["HMGET", "entries:4", first.id, "m98", "m99"]))[0]).toEqual([
      expect.any(String),
      expect.any(String),
      null,
    ]);
    expect((await redis(["ZCOUNT", "board:4", "-inf", "(1e12"]))[0]).toBe(101);
  });
});

describe("cheating", () => {
  const unverified = { status: 422, body: { error: "unverified" } };

  test("a game counts once, and only if it was dealt here", async () => {
    const { id, replay } = await submit(300, "ABC");
    expect((await post("finish", { id, replay })).status).toBe(404);
    expect((await post("claim", { id, name: "ABC" })).status).toBe(404);
    const made = crypto.randomUUID();
    await post("start", { id: made });
    expect((await post("finish", { id: made, replay })).status).toBe(404);
  });

  test("someone else's replay doesn't fit another board", async () => {
    const { replay } = await playGame();
    const other = await playGame();
    expect(await post("finish", { id: other.id, replay })).toEqual(unverified);
  });

  test("moves can't be sped up after playing", async () => {
    const { id, log } = await playGame(900);
    const [first] = log.steps;
    for (const s of log.steps) s.at = first.at + Math.round((s.at - first.at) / 3);
    const replay = encodeReplay(log);
    expect(await post("finish", { id, replay })).toEqual(unverified);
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
    expect(await post("finish", { id, replay })).toEqual(unverified);
  });

  test("a game with no start isn't ranked", async () => {
    const { id, seed } = await dealOne();
    const log: GameLog = { n: 4, seed, steps: [], dealtAt: Date.now() };
    for (const pos of solve(deal(4, seed))) addStep(log, pos, "tile", Date.now());
    const replay = encodeReplay(log);
    expect((await post("finish", { id, replay })).status).toBe(404);
  });

  test("bot-like speed is turned away", async () => {
    const { id, replay } = await playGame(30);
    expect(await post("finish", { id, replay })).toEqual(unverified);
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
    await post("finish", { id, replay });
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
      expect((await post("claim", { id, name })).status).toBe(400);
    }
    expect((await board()).body.entries).toEqual([]);
    expect((await post("claim", { id, name: "A1C" })).status).toBe(200);
  });

  test("a name can be all digits", async () => {
    const { claimed } = await submit(300, "007");
    expect(claimed.status).toBe(200);
    expect((await board()).body.entries.map((e) => e.name)).toEqual(["007"]);
  });

  test("junk is refused", async () => {
    const id = crypto.randomUUID();
    expect((await post("finish", { id })).status).toBe(400);
    expect((await post("finish", { id: "x" })).status).toBe(400);
    expect((await post("nope", { id })).status).toBe(404);
    expect((await board("7")).status).toBe(400);
  });

  test("game ids and replays are never given out", async () => {
    const { id, replay } = await submit(300, "ABC");
    const text = JSON.stringify((await board()).body);
    expect(text).not.toContain(id);
    expect(text).not.toContain(replay);
  });

  test("a database failure is reported, not thrown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    redis = () => Promise.reject(new Error("down"));
    expect((await post("deal")).status).toBe(503);
  });
});
