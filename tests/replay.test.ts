import { describe, expect, test } from "vite-plus/test";
import {
  addStep,
  deal,
  decodeReplay,
  encodeReplay,
  type GameLog,
  INPUTS,
  type Input,
  playThrough,
} from "../src/replay/replay.ts";
import { seededRandom } from "../src/replay/seed.ts";
import { verifyReplay } from "../src/replay/verify.ts";
import { solve } from "./solve.ts";

const SEED = "0123456789abcdef";

/** A solved 4 × 4 game, played at uneven human-like speeds. */
function play(seed = SEED, options: { input?: Input; gap?: () => number } = {}): GameLog {
  const random = seededRandom(seed);
  const gap = options.gap ?? (() => 120 + random() ** 3 * 900);
  const log: GameLog = { n: 4, seed, steps: [], dealtAt: 5000 };
  let now = log.dealtAt + 2345;
  for (const pos of solve(deal(4, seed))) {
    addStep(log, pos, options.input ?? "tile", now);
    now += gap();
  }
  return log;
}

const game = play();
const text = encodeReplay(game)!;

describe("format", () => {
  test("round-trips exactly", () => {
    const { dealtAt: _, ...replay } = game;
    expect(decodeReplay(text)).toEqual(replay);
  });

  test("round-trips every input, long slides and long waits", () => {
    for (let i = 0; i < 25; i++) {
      const seed = (i * 0x9e3779b1).toString(16).padStart(16, "7").slice(-16);
      const random = seededRandom(seed);
      const log: GameLog = { n: 4, seed, steps: [], dealtAt: 0 };
      const puzzle = deal(4, seed);
      let now = 0;
      const step = (pos: number) => {
        now += random() < 0.05 ? random() * 9e8 : random() * 400;
        if (puzzle.moveAt(pos)) addStep(log, pos, INPUTS[Math.floor(random() * 5)], now);
      };
      for (let k = 0; k < 60; k++) step(Math.floor(random() * 16));
      for (const pos of solve(puzzle)) step(pos);
      const { dealtAt: _, ...replay } = log;
      expect(decodeReplay(encodeReplay(log)!)).toEqual(replay);
    }
  });

  // If this fails, replays already out there no longer decode: bump VERSION.
  test("stays the same between releases", () => {
    expect(deal(4, SEED).tiles.join()).toMatchInlineSnapshot(
      `"5,4,7,12,3,13,14,9,0,11,15,1,6,8,2,10"`,
    );
    expect(deal(5, SEED).tiles.join()).toMatchInlineSnapshot(
      `"5,24,9,13,7,17,11,12,10,14,19,22,18,6,20,1,21,8,15,2,23,4,16,0,3"`,
    );
    expect(deal(6, SEED).tiles.join()).toMatchInlineSnapshot(
      `"20,19,29,15,25,33,32,21,12,35,31,18,6,34,0,1,9,8,17,22,14,28,2,11,13,10,16,7,27,4,30,24,5,23,26,3"`,
    );
    expect(text).toMatchInlineSnapshot(
      `"DAEjRWeJq83v2jSM46nWZARQI_106WVcv9ZPDtdxEwwMRF9QPtq_yoZq9blS2Qn70qVjCAnphBbG17y3uLJph2hwPN0tq39Raegc9rXvfJgMIdhIvF9_d63evKTlHT6dPPGIE585djueVmEk"`,
    );
  });

  test("won't encode an unfinished or impossible game", () => {
    expect(encodeReplay({ ...game, steps: game.steps.slice(0, -1) })).toBeNull();
    expect(encodeReplay({ ...game, steps: [...game.steps, game.steps[0]] })).toBeNull();
    for (const pos of [-1, 16, 1.5, Number.NaN]) {
      expect(playThrough({ ...game, steps: [{ pos, input: "tile", at: 1 }] })).toBeNull();
    }
  });
});

describe("verification", () => {
  const ticks = game.steps.map((s) => s.at * 10);
  const startedAt = ticks[0] + 300; // the server hears about everything a little late
  const receivedAt = ticks.at(-1)! + 400;
  const issued = { seed: SEED, issuedAt: 0, startedAt, receivedAt };

  test("accepts a real game and works out its score", () => {
    const result = verifyReplay(text, issued);
    if (!result.ok) throw new Error(result.reason);
    const { verdict } = result;
    expect(verdict.time).toBe(ticks.at(-1)! - ticks[0]);
    expect(verdict.moves).toBeGreaterThanOrEqual(game.steps.length);
    expect(verdict.inputs.tile).toBe(game.steps.length);
    expect(verdict.flags).toEqual([]);
  });

  test("rejects another board, or a time that isn't how long the game took", () => {
    const reason = (change: object) => verifyReplay(text, { ...issued, ...change });
    expect(reason({ seed: "f".repeat(16) })).toEqual({ ok: false, reason: "wrong-game" });
    const wrong = { ok: false, reason: "wrong-time" };
    expect(reason({ issuedAt: 5000 })).toEqual(wrong); // more time than has passed
    expect(reason({ startedAt: startedAt - 10_000 })).toEqual(wrong); // moves sped up
    expect(reason({ startedAt: startedAt + 10_000 })).toEqual(wrong); // start sent late
  });

  test("moves can't be reused on another seed", () => {
    expect(encodeReplay({ ...game, seed: "fedcba9876543210" })).toBeNull();
  });

  test("rejects junk and padded copies without hanging or throwing", () => {
    for (const bad of ["", "A", "!!!!", "AAAA", "IA", `${text}A`, `${text}AA`, `${text}AAAA`]) {
      expect(verifyReplay(bad).ok).toBe(false);
    }
    expect(verifyReplay(text.slice(0, -4)).ok).toBe(false);
  });

  test("changing any one character never passes as the same game", () => {
    for (let i = 0; i < text.length; i++) {
      const swapped = text.slice(0, i) + (text[i] === "Q" ? "R" : "Q") + text.slice(i + 1);
      const result = verifyReplay(swapped);
      // It may decode to some other legal solve, but never to this one.
      if (result.ok) expect(result.verdict.replay).not.toEqual(decodeReplay(text));
    }
  });

  test("flags scripts, impossible speed and robotic rhythm, but not keyboards", () => {
    const flags = (options: Parameters<typeof play>[1]) => {
      const result = verifyReplay(encodeReplay(play(SEED, options))!);
      return result.ok && result.verdict.flags;
    };
    expect(flags({ input: "script" })).toEqual(["scripted"]);
    expect(flags({ input: "key" })).toEqual([]);
    expect(flags({ gap: () => 300 })).toEqual(["mechanical-timing"]);
    expect(flags({ gap: () => 20 })).toContain("superhuman-speed");
  });
});
