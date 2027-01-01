import { deal, decodeReplay, type Input, type Replay, TICK } from "./replay.ts";
import type { Seed } from "./seed.ts";

/** What the server knows about a game it handed out. Epoch ms, on its own clock. */
export interface IssuedGame {
  seed: Seed;
  issuedAt: number;
  /** When it heard about the first move. */
  startedAt: number;
  /** When the finished game arrived. */
  receivedAt: number;
}

/** Signs that a person didn't play this. None is proof on its own. */
export type Flag =
  | "scripted" // the browser reported events no person caused
  | "superhuman-speed"
  | "mechanical-timing" // gaps between moves are too even
  | "near-perfect"; // so few moves that a solver probably found them

export interface Verdict {
  replay: Replay;
  /** ms from the first move to the last. */
  time: number;
  /** Tiles moved, counted the way the game does. */
  moves: number;
  inputs: Record<Input, number>;
  flags: Flag[];
}

export type Rejection = "not-a-solve" | "wrong-game" | "wrong-time";

const BURST = 20; // moves in a row
const FASTEST_BURST = 60; // ms per move, averaged over a burst
const FASTEST_GAME: Record<number, number> = { 4: 6_000, 5: 15_000, 6: 30_000 }; // ms
const EVENEST = 0.08; // standard deviation of the gaps relative to their mean
/**
 * Moves relative to how far the tiles are from home. The shortest solutions
 * average about 1.4 on 4 × 4 and less on bigger boards. People need far more.
 */
const FEWEST_MOVES = 1.6;
/** How far the replay's clock may be from the server's, for slow connections (ms). */
const SLACK = 2_000;

/**
 * Checks a submitted replay by playing it again. Time and moves come from the
 * replay itself, so there's no separate score to trust.
 *
 * Without `issued` this only proves the moves solve the seed's board. With it,
 * the player can't have picked an easy board, and the time has to match how long
 * the server saw the game take. A shorter one means the moves were retimed.
 */
export function verifyReplay(
  text: string,
  issued?: IssuedGame,
): { ok: true; verdict: Verdict } | { ok: false; reason: Rejection } {
  const replay = decodeReplay(text);
  if (!replay) return { ok: false, reason: "not-a-solve" };
  const { n, seed, steps } = replay;

  const puzzle = deal(n, seed);
  const distance = puzzle.distance();
  const inputs: Record<Input, number> = { zone: 0, tile: 0, drag: 0, key: 0, script: 0 };
  let moves = 0;
  for (const { pos, input } of steps) {
    moves += puzzle.moveAt(pos);
    inputs[input]++;
  }
  const times = steps.map((s) => s.at * TICK);
  const time = times.at(-1)! - times[0];

  if (issued) {
    if (issued.seed !== seed) return { ok: false, reason: "wrong-game" };
    const sinceDealt = issued.receivedAt - issued.issuedAt;
    const played = issued.receivedAt - issued.startedAt;
    if (times.at(-1)! > sinceDealt + SLACK || Math.abs(played - time) > SLACK) {
      return { ok: false, reason: "wrong-time" };
    }
  }

  const flags = findFlags(times, inputs);
  if (time < FASTEST_GAME[n] && !flags.includes("superhuman-speed")) flags.push("superhuman-speed");
  if (moves < distance * FEWEST_MOVES) flags.push("near-perfect");
  return { ok: true, verdict: { replay, time, moves, inputs, flags } };
}

function findFlags(times: number[], inputs: Record<Input, number>): Flag[] {
  const flags: Flag[] = [];
  if (inputs.script) flags.push("scripted");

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
