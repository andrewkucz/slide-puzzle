export interface Best {
  time?: number;
  moves?: number;
}

export const SIZES = [4, 5, 6];

const BEST_KEY = "slide:best:v1";
const SIZE_KEY = "slide:size:v1";
const LOCK_KEY = "slide:shuffle-lock:v1";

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

/** When the next shuffle is allowed (epoch ms). Stored so a reload can't skip the wait. */
export function getShuffleLock(): number {
  return read<number>(LOCK_KEY, 0);
}

export function setShuffleLock(until: number): void {
  write(LOCK_KEY, until);
}
