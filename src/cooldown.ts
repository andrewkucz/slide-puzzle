import { getShuffleLock, setShuffleLock } from "./storage.ts";

/**
 * Wait between shuffles, so nobody can spam for an easy board. The end time is
 * stored, so leaving the game or reloading doesn't skip it.
 */
export class Cooldown {
  private readonly duration: number;
  private readonly onTick: (secondsLeft: number) => void;
  private until = getShuffleLock();
  private timer = 0;

  /** `onTick` gets the whole seconds left, once a second, ending with 0. */
  constructor(duration: number, onTick: (secondsLeft: number) => void) {
    this.duration = duration;
    this.onTick = onTick;
    this.tick();
  }

  start(): void {
    this.set(Date.now() + this.duration);
  }

  clear(): void {
    this.set(0);
  }

  private set(until: number): void {
    this.until = until;
    setShuffleLock(until);
    this.tick();
  }

  private tick(): void {
    clearTimeout(this.timer);
    const now = Date.now();
    // If the device clock was moved back, never wait longer than one cooldown.
    this.until = Math.min(this.until, now + this.duration);
    const left = Math.max(this.until - now, 0);
    this.onTick(Math.ceil(left / 1000));
    if (left > 0) this.timer = window.setTimeout(() => this.tick(), left % 1000 || 1000);
  }
}
