import { getShuffleLimits, setShuffleLimits } from "./storage.ts";

/** Shuffles that can be used back to back. */
const BURST = 3;
/** How long it takes to earn one back (ms). */
const REFILL = 10_000;

/**
 * Limits shuffles, so nobody can spam for an easy board. Each size has its own
 * allowance. It's stored, so leaving the game or reloading doesn't reset it.
 */
export class ShuffleLimit {
  /** When each size will have its full allowance back (epoch ms). */
  private readonly fullAt = getShuffleLimits();

  /** Time until a board of this size can be dealt (ms). 0 if it can be now. */
  wait(size: number): number {
    return Math.max(this.untilFull(size) - (BURST - 1) * REFILL, 0);
  }

  use(size: number): void {
    this.set(size, Date.now() + this.untilFull(size) + REFILL);
  }

  /** Gives a size its full allowance back. */
  reset(size: number): void {
    this.set(size, 0);
  }

  private untilFull(size: number): number {
    const now = Date.now();
    // If the device clock was moved back, never wait longer than a full refill.
    const at = Math.min(this.fullAt[size] || 0, now + BURST * REFILL);
    this.fullAt[size] = at;
    return Math.max(at - now, 0);
  }

  private set(size: number, at: number): void {
    this.fullAt[size] = at;
    setShuffleLimits(this.fullAt);
  }
}
