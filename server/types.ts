import type { Seed } from "../src/replay/seed.ts";

/** Places shown. Times below them still get a rank. */
export const PLACES = 10;

export interface Dealt {
  id: string;
  seed: Seed;
}

export interface Finished {
  /** Where this time ranks among all those submitted. */
  place: number;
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
  /** Can be below the places shown. */
  place: number;
  entry: Entry;
}

export type ApiError =
  | "bad-request"
  | "not-found"
  | "unknown-game" // never dealt, expired or already used
  | "unverified"
  | "too-many"
  | "unavailable";
