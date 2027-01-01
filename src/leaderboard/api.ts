import type { ApiError, Board, Claimed, Dealt, Finished } from "../../server/types.ts";
import { getPlayer } from "../storage.ts";

export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError | "offline" };

const STALE = 60 * 60 * 1000; // ms before a board fetched in advance is too old to use
const FRESH = 30 * 1000; // ms a leaderboard is used for before asking again
const MAX_WAIT = 1000; // ms to hold up a new game for the server

async function call<T>(path: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const response = await fetch(`/api/${path}`, init);
    const data: unknown = await response.json();
    if (response.ok) return { ok: true, data: data as T };
    return { ok: false, error: (data as { error: ApiError }).error };
  } catch {
    return { ok: false, error: "offline" };
  }
}

/** `keepalive` lets it finish even if the page is closed. */
const post = <T>(path: string, body: object = {}) =>
  call<T>(path, { method: "POST", body: JSON.stringify(body), keepalive: true });

let next: Promise<Dealt | null> | null = null;
let fetchedAt = 0;

/** Asks for the next board ahead of time, so a new game can start at once. */
export function prepareGame(): void {
  if (next && Date.now() - fetchedAt < STALE) return;
  fetchedAt = Date.now();
  const request = post<Dealt>("deal").then((result) => {
    if (result.ok) return result.data;
    if (next === request) next = null; // try again next time
    return null;
  });
  next = request;
}

/** A board picked by the server, or null if it can't be reached in time. */
export async function takeGame(): Promise<Dealt | null> {
  prepareGame();
  const ready = next;
  next = null;
  const timeout = new Promise<null>((resolve) => setTimeout(resolve, MAX_WAIT, null));
  const game = await Promise.race([ready, timeout]);
  if (game) prepareGame();
  return game;
}

/** Call on the first move. The server times the game from here. */
export function startGame(id: string): void {
  void post("start", { id });
}

export const finishGame = (id: string, replay: string): Promise<Result<Finished>> =>
  post("finish", { id, replay, player: getPlayer() });

export const claimPlace = (id: string, name: string): Promise<Result<Claimed>> =>
  post("claim", { id, name, player: getPlayer() });

interface Loaded {
  at: number;
  request: Promise<Result<Board>>;
  /** The last one that arrived, kept while a newer one loads. */
  board?: Board;
}
const boards = new Map<number, Loaded>();

/** Fetches a leaderboard, unless it was just fetched or is already on its way. */
export function loadBoard(n: number): Promise<Result<Board>> {
  const last = boards.get(n);
  if (last && Date.now() - last.at < FRESH) return last.request;
  const request = call<Board>(`leaderboard?size=${n}`).then((result) => {
    if (result.ok) loaded.board = result.data;
    else loaded.at = 0; // try again next time
    return result;
  });
  const loaded: Loaded = { at: Date.now(), request, board: last?.board };
  boards.set(n, loaded);
  return request;
}

/** The newest leaderboard that has arrived, if any. */
export const latestBoard = (n: number): Board | undefined => boards.get(n)?.board;

/** Keeps a leaderboard that came with another answer. */
export function keepBoard(n: number, board: Board): void {
  boards.set(n, { at: Date.now(), request: Promise.resolve({ ok: true, data: board }), board });
}
