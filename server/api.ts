import { verifyReplay } from "../src/replay/verify.ts";
import { newSeed, type Seed } from "../src/replay/seed.ts";
import { isAllowed, isName } from "./names.ts";
import type { Redis } from "./redis.ts";
import {
  type ApiError,
  type Board,
  type Claimed,
  type Dealt,
  type Entry,
  type Finished,
  PLACES,
} from "./types.ts";

const KEPT = 100; // spares, in case any shown are ever deleted

const GAME_TTL = 24 * 60 * 60; // seconds a dealt board stays playable for a ranked time
const WIN_TTL = 60 * 60; // seconds to enter a name after winning

const DEAL_WINDOW = 10 * 60; // seconds
const DEALS_PER_WINDOW = 60; // per IP address
const DAY = 24 * 60 * 60;
const NEW_PLAYERS_PER_DAY = 3; // per IP address and size, so one person can't fill the board

const MAX_BODY = 64 * 1024;

interface Win {
  n: number;
  time: number;
  moves: number;
  finishedAt: number;
  replay: string;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

const json = (body: unknown, status = 200, cache = "no-store") =>
  Response.json(body, { status, headers: { "Cache-Control": cache } });
const fail = (error: ApiError, status: number) => json({ error }, status);

const boardKey = (n: number) => `board:${n}`;
const entriesKey = (n: number) => `entries:${n}`;

/** Lower is better. Of two equal times, the earlier one wins. */
const score = ({ time, finishedAt }: Win) => time + finishedAt / 1e13;

/**
 * The leaderboard's API, at /api/<action>. A ranked game goes:
 *   deal    the server picks the board
 *   start   sent on the first move, so the server can time the game itself
 *   finish  the recorded moves are checked and timed. Each game counts once
 *   claim   puts a name to the time, if it made the board
 */
export async function handle(request: Request, redis: Redis): Promise<Response> {
  const now = Date.now(); // before anything slow, as games are timed by it
  const url = new URL(request.url);
  const action = url.pathname.split("/").at(-1);
  try {
    if (request.method === "GET" && action === "leaderboard") {
      const n = Number(url.searchParams.get("size"));
      if (![4, 5, 6].includes(n)) return fail("bad-request", 400);
      return json(await readBoard(redis, n), 200, "public, max-age=0, s-maxage=10");
    }
    if (request.method !== "POST") return fail("not-found", 404);

    const ip = request.headers.get("x-real-ip") ?? "unknown";
    if (action === "deal") return await dealGame(redis, ip, now);

    const body = await readBody(request);
    if (!body || !isId(body.id)) return fail("bad-request", 400);
    if (action === "start") {
      await redis(["SET", `start:${body.id}`, now, "EX", GAME_TTL, "NX"]);
      return json({});
    }
    if (!isId(body.player)) return fail("bad-request", 400);
    if (action === "finish") return await finish(redis, body, body.id, body.player, now);
    if (action === "claim") {
      const country = request.headers.get("x-vercel-ip-country") ?? "";
      const known = /^[A-Z]{2}$/.test(country) ? country : null;
      return await claim(redis, body, body.id, body.player, known, ip, now);
    }
    return fail("not-found", 404);
  } catch (error) {
    console.error(error);
    return fail("unavailable", 503);
  }
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const body: unknown = JSON.parse(text);
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Counts a use of `name`, and reports whether that's more than `limit` in this window. */
async function overLimit(
  redis: Redis,
  name: string,
  limit: number,
  window: number,
  now: number,
): Promise<boolean> {
  const key = `limit:${name}:${Math.floor(now / 1000 / window)}`;
  const [count] = await redis(["INCR", key], ["EXPIRE", key, window]);
  return Number(count) > limit;
}

async function dealGame(redis: Redis, ip: string, now: number): Promise<Response> {
  if (await overLimit(redis, `deal:${ip}`, DEALS_PER_WINDOW, DEAL_WINDOW, now)) {
    return fail("too-many", 429);
  }
  const dealt: Dealt = { id: crypto.randomUUID(), seed: newSeed() };
  const game = JSON.stringify({ seed: dealt.seed, issuedAt: now });
  await redis(["SET", `game:${dealt.id}`, game, "EX", GAME_TTL]);
  return json(dealt);
}

async function finish(
  redis: Redis,
  body: Record<string, unknown>,
  id: string,
  player: string,
  now: number,
): Promise<Response> {
  if (typeof body.replay !== "string") return fail("bad-request", 400);
  const [game, startedAt] = await redis(["GETDEL", `game:${id}`], ["GETDEL", `start:${id}`]);
  if (typeof game !== "string" || startedAt === null) return fail("unknown-game", 404);

  const { seed, issuedAt } = JSON.parse(game) as { seed: Seed; issuedAt: number };
  const issued = { seed, issuedAt, startedAt: Number(startedAt), receivedAt: now };
  const result = verifyReplay(body.replay, issued);
  if (!result.ok || result.verdict.flags.length) {
    console.warn("Rejected", result.ok ? result.verdict.flags.join() : result.reason);
    return fail("unverified", 422);
  }

  const { replay, time, moves } = result.verdict;
  const win: Win = { n: replay.n, time, moves, finishedAt: now, replay: body.replay };
  const [previous, better] = await redis(
    ["ZSCORE", boardKey(win.n), player],
    ["ZCOUNT", boardKey(win.n), "-inf", `(${score(win)}`],
  );
  const improved = previous === null || score(win) < Number(previous);
  const place = Number(better) + 1;
  if (!improved || place > PLACES) return json({ place: null } satisfies Finished);

  await redis(["SET", `win:${id}`, JSON.stringify(win), "EX", WIN_TTL]);
  return json({ place } satisfies Finished);
}

async function claim(
  redis: Redis,
  body: Record<string, unknown>,
  id: string,
  player: string,
  country: string | null,
  ip: string,
  now: number,
): Promise<Response> {
  const { name } = body;
  if (!isName(name)) return fail("bad-request", 400);
  if (!isAllowed(name)) return fail("name-not-allowed", 422);

  const [stored] = await redis(["GETDEL", `win:${id}`]);
  if (typeof stored !== "string") return fail("unknown-game", 404);
  const win = JSON.parse(stored) as Win;
  const { n, time, moves, replay } = win;
  const board = boardKey(n);
  const entries = entriesKey(n);

  const [previous] = await redis(["ZSCORE", board, player]);
  if (
    previous === null &&
    (await overLimit(redis, `new:${n}:${ip}`, NEW_PLAYERS_PER_DAY, DAY, now))
  ) {
    return fail("too-many", 429);
  }

  // The replay isn't shown anywhere, but lets every entry be checked again later.
  const entry = JSON.stringify({ name, country, time, moves, replay });
  const [changed] = await redis(["ZADD", board, "LT", "CH", score(win), player]);
  if (Number(changed)) await redis(["HSET", entries, player, entry]);
  const [extra] = await redis(["ZRANGE", board, KEPT, -1]);
  const dropped = extra as string[];
  if (dropped.length) await redis(["ZREM", board, ...dropped], ["HDEL", entries, ...dropped]);

  const [better] = await redis(["ZCOUNT", board, "-inf", `(${score(win)}`]);
  const claimed: Claimed = { place: Number(better) + 1, ...(await readBoard(redis, n)) };
  return json(claimed);
}

async function readBoard(redis: Redis, n: number): Promise<Board> {
  const [players] = await redis(["ZRANGE", boardKey(n), 0, PLACES - 1]);
  const ids = players as string[];
  if (!ids.length) return { entries: [] };
  const [stored] = await redis(["HMGET", entriesKey(n), ...ids]);
  // Only what the board shows: player ids are private, as they let you replace an entry.
  const entries = (stored as (string | null)[]).flatMap((text) => {
    if (!text) return [];
    const { name, country, time } = JSON.parse(text) as Entry;
    return [{ name, country, time }];
  });
  return { entries };
}
