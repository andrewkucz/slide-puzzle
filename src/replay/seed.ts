/** 64 bits as 16 hex digits. A seed and a size fully determine a board. */
export type Seed = string;

export const isSeed = (value: unknown): value is Seed =>
  typeof value === "string" && /^[0-9a-f]{16}$/.test(value);

export function newSeed(): Seed {
  const words = crypto.getRandomValues(new Uint32Array(2));
  return [...words].map((w) => w.toString(16).padStart(8, "0")).join("");
}

/**
 * Drop-in for Math.random that always gives the same sequence for a seed (sfc32).
 * Changing it changes every board, which would break existing replays.
 */
export function seededRandom(seed: Seed): () => number {
  let a = Number.parseInt(seed.slice(0, 8), 16) | 0;
  let b = Number.parseInt(seed.slice(8), 16) | 0;
  let c = 0;
  let counter = 1;
  const next = () => {
    const out = (((a + b) | 0) + counter) | 0;
    counter = (counter + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + out) | 0;
    return (out >>> 0) / 2 ** 32;
  };
  for (let i = 0; i < 15; i++) next(); // mix the seed in
  return next;
}
