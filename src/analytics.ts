declare global {
  interface Window {
    /** From the Umami script in index.html. Missing if it's blocked or still loading. */
    umami?: { track(event: string, data: Record<string, string | number>): void };
  }
}

const sizeName = (n: number) => `${n}x${n}`;

export function trackStart(n: number): void {
  window.umami?.track("game-start", { size: sizeName(n) });
}

export function trackWin(n: number, time: number, moves: number): void {
  window.umami?.track("game-win", { size: sizeName(n), seconds: Math.round(time / 1000), moves });
}
