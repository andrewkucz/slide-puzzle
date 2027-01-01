import type { Seed } from "../src/replay/seed.ts";

/** Places shown, and what a time has to reach to get on the board. */
export const PLACES = 10;

export interface Dealt {
  id: string;
  seed: Seed;
}

export interface Finished {
  /** Where this time would go on the board, or null if it doesn't get on. */
  place: number | null;
}

export interface Entry {
  name: string;
  /** ISO code, or null if unknown. */
  country: string | null;
  /** ms */
  time: number;
}

export interface Board {
  entries: Entry[];
}

export interface Claimed extends Board {
  place: number;
}

export type ApiError =
  | "bad-request"
  | "not-found"
  | "unknown-game" // never dealt, expired or already used
  | "unverified"
  | "name-not-allowed"
  | "too-many"
  | "unavailable";
