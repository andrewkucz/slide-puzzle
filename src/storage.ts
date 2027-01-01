import { isName } from "../server/names.ts";
import type { GameLog } from "./replay/replay.ts";

export interface Best {
  time?: number;
  moves?: number;
  /** How each record was set (see replay/). */
  timeReplay?: string;
  movesReplay?: string;
}

export const SIZES = [4, 5, 6];

const BEST_KEY = "slide:best:v1";
const SIZE_KEY = "slide:size:v1";
const GAME_KEY = "slide:game:v1";
const LIMITS_KEY = "slide:shuffle-limits:v1";
const PLAYER_KEY = "slide:player:v1";
const NAME_KEY = "slide:name:v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable (private mode, quota): scores just won't persist.
  }
}

export function getBest(size: number): Best {
  return read<Record<string, Best>>(BEST_KEY, {})[size] ?? {};
}

/** Records a finished game and reports which records it beat. */
export function recordResult(
  size: number,
  time: number,
  moves: number,
  replay?: string,
): { time: boolean; moves: boolean } {
  const all = read<Record<string, Best>>(BEST_KEY, {});
  const prev = all[size] ?? {};
  const beat = {
    time: prev.time === undefined || time < prev.time,
    moves: prev.moves === undefined || moves < prev.moves,
  };
  all[size] = {
    time: beat.time ? time : prev.time,
    moves: beat.moves ? moves : prev.moves,
    timeReplay: beat.time ? replay : prev.timeReplay,
    movesReplay: beat.moves ? replay : prev.movesReplay,
  };
  write(BEST_KEY, all);
  return beat;
}

export function getSize(): number {
  const size = read<number>(SIZE_KEY, 4);
  return SIZES.includes(size) ? size : 4;
}

export function setSize(size: number): void {
  write(SIZE_KEY, size);
}

/** An unfinished game. */
export interface SavedGame {
  tiles: number[];
  moves: number;
  /** Epoch ms of the first move, or null before it. */
  startedAt: number | null;
  /** Missing from games saved before replays existed. */
  log?: GameLog;
}

export function getGame(): SavedGame | null {
  const game = read<SavedGame | null>(GAME_KEY, null);
  const valid =
    Array.isArray(game?.tiles) &&
    SIZES.includes(Math.sqrt(game.tiles.length)) &&
    Number.isFinite(game.moves) &&
    (game.startedAt === null || Number.isFinite(game.startedAt));
  return valid ? game : null;
}

/** Pass null once the game is over. */
export function setGame(game: SavedGame | null): void {
  write(GAME_KEY, game);
}

/** See ShuffleLimit. */
export function getShuffleLimits(): Record<string, number> {
  return read<Record<string, number>>(LIMITS_KEY, {});
}

export function setShuffleLimits(limits: Record<string, number>): void {
  write(LIMITS_KEY, limits);
}

/**
 * A random id that ties this browser to its leaderboard entries, so a better
 * time replaces the old one. Kept private: it's all that proves they're yours.
 */
export function getPlayer(): string {
  const saved = read<string | null>(PLAYER_KEY, null);
  if (saved) return saved;
  const player = crypto.randomUUID();
  write(PLAYER_KEY, player);
  return player;
}

/** The last name entered on the leaderboard. */
export function getName(): string {
  const name = read<unknown>(NAME_KEY, null);
  return isName(name) ? name : "AAA";
}

export function setName(name: string): void {
  write(NAME_KEY, name);
}
