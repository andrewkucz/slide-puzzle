import { deal, decodeReplay, type Input, type Replay, TICK } from "./replay.ts";
import type { Seed } from "./seed.ts";

/** What the server knows about a game it handed out. */
export interface IssuedGame {
  n: number;
  seed: Seed;
  /** Epoch ms on the server's clock. */
  issuedAt: number;
  receivedAt: number;
}

/** Worth a closer look. None of these is proof on its own. */
export type Flag =
  | "scripted" // the browser reported events no person caused
  | "keyboard" // not played by tapping or clicking
  | "superhuman-speed"
  | "mechanical-timing"; // gaps between moves are too even

export interface Verdict {
  replay: Replay;
  /** ms from the first move to the last. */
  time: number;
  /** Tiles moved, counted the way the game does. */
  moves: number;
  inputs: Record<Input, number>;
  flags: Flag[];
}

export type Rejection = "not-a-solve" | "wrong-game" | "impossible-time";

const BURST = 20; // moves in a row
const FASTEST_BURST = 60; // ms per move, averaged over a burst
const EVENEST = 0.08; // standard deviation of the gaps relative to their mean

/**
 * Checks a submitted replay by playing it again. Time and moves come from the
 * replay itself, so there's no separate score to trust.
 *
 * Without `issued` this only proves the moves solve the seed's board. With it,
 * the player can't have picked an easy board, or claim more time than has passed.
 */
export function verifyReplay(
  text: string,
  issued?: IssuedGame,
): { ok: true; verdict: Verdict } | { ok: false; reason: Rejection } {
  const replay = decodeReplay(text);
  if (!replay) return { ok: false, reason: "not-a-solve" };
  const { n, seed, steps } = replay;

  if (issued) {
    if (issued.n !== n || issued.seed !== seed) return { ok: false, reason: "wrong-game" };
    const window = issued.receivedAt - issued.issuedAt;
    if (steps.at(-1)!.at * TICK > window) return { ok: false, reason: "impossible-time" };
  }

  const puzzle = deal(n, seed);
  const inputs: Record<Input, number> = { zone: 0, tile: 0, drag: 0, key: 0, script: 0 };
  let moves = 0;
  for (const { pos, input } of steps) {
    moves += puzzle.moveAt(pos);
    inputs[input]++;
  }
  const times = steps.map((s) => s.at * TICK);
  const time = times.at(-1)! - times[0];
  return { ok: true, verdict: { replay, time, moves, inputs, flags: findFlags(times, inputs) } };
}

function findFlags(times: number[], inputs: Record<Input, number>): Flag[] {
  const flags: Flag[] = [];
  if (inputs.script) flags.push("scripted");
  if (inputs.key) flags.push("keyboard");

  const fast = times.some(
    (t, i) => i + BURST < times.length && times[i + BURST] - t < BURST * FASTEST_BURST,
  );
  if (fast) flags.push("superhuman-speed");

  const gaps = times.slice(1).map((t, i) => t - times[i]);
  if (gaps.length >= BURST) {
    const mean = gaps.reduce((a, b) => a + b) / gaps.length;
    const deviation = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
    if (deviation < mean * EVENEST) flags.push("mechanical-timing");
  }
  return flags;
}
