/**
 * Real time since a game started. It works from the time of day rather than a
 * running counter, so it keeps counting with the tab hidden, the phone asleep or
 * the page closed: rebuild it from a saved `startedAt` and it picks up the rest.
 */
export class GameClock {
  /** Epoch ms, or null before the first move. */
  startedAt: number | null;
  private stoppedAt: number | null = null;

  constructor(startedAt: number | null = null) {
    this.startedAt = startedAt;
  }

  get running(): boolean {
    return this.startedAt !== null && this.stoppedAt === null;
  }

  get elapsed(): number {
    if (this.startedAt === null) return 0;
    // Never negative, even if the device clock was moved back.
    return Math.max((this.stoppedAt ?? Date.now()) - this.startedAt, 0);
  }

  /** Does nothing if already started. */
  start(now = Date.now()): void {
    this.startedAt ??= now;
  }

  stop(now = Date.now()): void {
    this.stoppedAt ??= now;
  }
}

/** 83456 → "1:23", and from an hour up 3683456 → "1:01:23" */
export function formatSeconds(ms: number): string {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, "0");
  if (hours) return `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`;
  return `${minutes}:${seconds}`;
}

/** Like `formatSeconds`, but with tenths under an hour: 83456 → "1:23.4" */
export function formatTime(ms: number): string {
  const time = formatSeconds(ms);
  return ms < 3_600_000 ? `${time}.${Math.floor(ms / 100) % 10}` : time;
}
