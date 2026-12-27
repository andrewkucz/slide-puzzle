/** Counts up in ms and can be paused and resumed. */
export class Stopwatch {
  private banked = 0;
  private startedAt: number | null = null;

  get running(): boolean {
    return this.startedAt !== null;
  }

  get elapsed(): number {
    return this.banked + (this.startedAt === null ? 0 : performance.now() - this.startedAt);
  }

  start(): void {
    this.startedAt ??= performance.now();
  }

  stop(): void {
    this.banked = this.elapsed;
    this.startedAt = null;
  }

  reset(): void {
    this.banked = 0;
    this.startedAt = null;
  }
}

/** 83456 → "1:23.4" */
export function formatTime(ms: number): string {
  const tenths = Math.floor(ms / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths % 10}`;
}
