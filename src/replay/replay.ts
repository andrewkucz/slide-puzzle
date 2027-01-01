import { Puzzle } from "../puzzle.ts";
import { type BitCoder, Decoder, Encoder } from "./range-coder.ts";
import { isSeed, type Seed, seededRandom } from "./seed.ts";

/**
 * How a move was made. "script" is an event the browser says no person caused.
 * Order matters: it's part of the format.
 */
export const INPUTS = ["zone", "tile", "drag", "key", "script"] as const;
export type Input = (typeof INPUTS)[number];

/** Times are kept in hundredths of a second. */
export const TICK = 10;

export interface Step {
  /** Board position of the tile that was moved toward the gap. */
  pos: number;
  input: Input;
  /** Ticks since the board was dealt. */
  at: number;
}

/** Everything needed to play a game again. */
export interface Replay {
  n: number;
  seed: Seed;
  steps: Step[];
}

/** A replay still being recorded. */
export interface GameLog extends Replay {
  /** Epoch ms. */
  dealtAt: number;
  /** The server's id for the game. Missing if it was dealt offline, so isn't ranked. */
  id?: string;
}

/** Bump whenever old replays would no longer decode, including shuffle changes. */
const VERSION = 1;
const HEADER = 9; // version and size, then the seed
const MAX_STEPS = 50_000;
const MAX_WAIT = 2 ** 31 - 1; // ticks, about 8 months

/**
 * Real steps take around 8 bits, and never less than half of one on average.
 * Past that it's junk, and there's no point decoding it to the end.
 */
const mostSteps = (payloadBytes: number) => Math.min(64 + payloadBytes * 16, MAX_STEPS);

export function deal(n: number, seed: Seed): Puzzle {
  return Puzzle.shuffled(n, seededRandom(seed));
}

export function addStep(log: GameLog, pos: number, input: Input, now: number): void {
  const last = log.steps.at(-1)?.at ?? 0;
  const at = Math.floor((now - log.dealtAt) / TICK);
  // Time never runs backwards, even if the device clock does.
  log.steps.push({ pos, input, at: Math.min(Math.max(at, last), last + MAX_WAIT) });
}

/** The board after every step, or null if the log doesn't add up. */
export function playThrough({ n, seed, steps }: Replay): Puzzle | null {
  if (![4, 5, 6].includes(n) || !isSeed(seed) || !Array.isArray(steps)) return null;
  const puzzle = deal(n, seed);
  const count = n * n;
  let last = 0;
  for (const step of steps) {
    const { pos, input, at } = step ?? {};
    if (!Number.isInteger(at) || at < last || at - last > MAX_WAIT) return null;
    if (!Number.isInteger(pos) || pos < 0 || pos >= count) return null;
    if (!INPUTS.includes(input) || puzzle.isSolved() || !puzzle.moveAt(pos)) return null;
    last = at;
  }
  return puzzle;
}

/**
 * Packs a finished game into a short URL-safe string. Returns null if the steps
 * don't solve the board.
 */
export function encodeReplay(replay: Replay): string | null {
  if (replay.steps.length > MAX_STEPS || !playThrough(replay)?.isSolved()) return null;
  const { n, seed, steps } = replay;
  const coder = new Encoder();
  const codec = new StepCodec(coder, deal(n, seed));
  for (const step of steps) codec.next(step);
  const payload = coder.finish();
  if (steps.length > mostSteps(payload.length)) return null;
  const seedBytes = seed.match(/../g)!.map((hex) => Number.parseInt(hex, 16));
  const bytes = [(VERSION << 3) | n, ...seedBytes, ...payload];
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** Unpacks a replay, or returns null if it isn't one that solves its board. */
export function decodeReplay(text: string): Replay | null {
  if (!/^[\w-]+$/.test(text) || text.length % 4 === 1) return null;
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const n = bytes[0] & 7;
  if (bytes.length < HEADER || bytes[0] >> 3 !== VERSION || n < 4 || n > 6) return null;

  const seed = [...bytes.subarray(1, HEADER)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const puzzle = deal(n, seed);
  const codec = new StepCodec(new Decoder(bytes.subarray(HEADER)), puzzle);
  const steps: Step[] = [];
  const limit = mostSteps(bytes.length - HEADER);
  // There's no length field: the game is over when the board is solved.
  while (!puzzle.isSolved()) {
    if (steps.length === limit) return null;
    steps.push(codec.next());
  }
  // Each game has exactly one encoding, so padded or altered copies don't pass.
  const replay = { n, seed, steps };
  return encodeReplay(replay) === text ? replay : null;
}

/**
 * The step format, for both reading and writing. It follows along on the board
 * and only ever describes legal moves: a choice with one legal answer isn't
 * stored, and an illegal move can't be.
 */
class StepCodec {
  private readonly coder: BitCoder;
  private readonly puzzle: Puzzle;
  private input = 0;
  private axis = 0;
  private turns = ""; // whether each of the last two moves changed axis
  private readonly directions = [0, 0]; // last one along each axis
  private at = 0;
  private started = false;

  constructor(coder: BitCoder, puzzle: Puzzle) {
    this.coder = coder;
    this.puzzle = puzzle;
  }

  /** Writes `step`, or reads one if decoding. Also plays it on the board. */
  next(step?: Step): Step {
    const input = this.nextInput(step ? INPUTS.indexOf(step.input) : 0);
    const pos = this.nextPos(step?.pos ?? 0, input);
    this.at += this.nextWait((step?.at ?? 0) - this.at);
    this.started = true;
    this.puzzle.moveAt(pos);
    return { pos, input: INPUTS[input], at: this.at };
  }

  /** People stick to one kind of input, so "same as before" is nearly free. */
  private nextInput(input: number): number {
    if (this.coder.bit("same input", Number(input !== this.input))) {
      let choice = 0;
      const last = INPUTS.length - 1;
      while (choice < last && this.coder.bit(`input ${choice}`, Number(choice < input))) choice++;
      this.input = choice;
    }
    return this.input;
  }

  private nextPos(pos: number, input: number): number {
    const { coder, puzzle } = this;
    const { n, blank } = puzzle;
    const isRow = puzzle.row(pos) === puzzle.row(blank);
    const turn = coder.bit(`turn ${this.turns}`, Number((isRow ? 0 : 1) !== this.axis));
    if (turn) this.axis = 1 - this.axis;
    this.turns = `${this.turns.slice(-1)}${turn}`;
    const { axis } = this;

    const [from, to] = [blank, pos].map((p) => (axis === 0 ? puzzle.col(p) : puzzle.row(p)));
    let forward = from === 0 ? 1 : 0;
    if (from > 0 && from < n - 1) {
      forward = coder.bit(`forward ${turn} ${this.directions[axis]}`, Number(to > from));
    }
    this.directions[axis] = forward;

    const furthest = forward ? n - 1 - from : from;
    let distance = 1;
    while (
      distance < furthest &&
      coder.bit(`further ${input} ${distance}`, Number(distance < Math.abs(to - from)))
    ) {
      distance++;
    }
    return blank + (forward ? distance : -distance) * (axis === 0 ? 1 : n);
  }

  /** Ticks since the last step: the number of bits first, then the bits. */
  private nextWait(wait: number): number {
    const { coder } = this;
    const context = this.started ? "wait" : "first wait";
    const width = 32 - Math.clz32(wait);
    let node = 1;
    for (let i = 4; i >= 0; i--)
      node = node * 2 + coder.bit(`${context} ${node}`, (width >> i) & 1);
    const bits = node - 32;
    if (bits < 2) return bits;
    // The leading 1 is implied. The bit after it is still worth predicting.
    const second = coder.bit(`second ${bits}`, (wait >>> (bits - 2)) & 1);
    return (2 + second) * 2 ** (bits - 2) + coder.raw(wait, bits - 2);
  }
}
