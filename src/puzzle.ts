/** Direction a tile travels when it slides into the empty slot. */
export type Dir = "up" | "down" | "left" | "right";

/** Top / bottom, then left / right. */
export type Corner = "tl" | "tr" | "bl" | "br";

const OPPOSITE: Record<Dir, Dir> = { up: "down", down: "up", left: "right", right: "left" };

/**
 * Sliding puzzle state. `tiles[pos]` holds the tile number at board position
 * `pos` (row-major), with 0 marking the empty slot. Solved = 1..N-1 then 0.
 */
export class Puzzle {
  readonly n: number;
  readonly tiles: number[];
  blank: number;

  private constructor(n: number, tiles: number[]) {
    this.n = n;
    this.tiles = tiles;
    this.blank = tiles.indexOf(0);
  }

  static solved(n: number): Puzzle {
    const count = n * n;
    return new Puzzle(
      n,
      Array.from({ length: count }, (_, i) => (i + 1) % count),
    );
  }

  /** Rebuilds a saved board, or returns null if `tiles` isn't a valid one. */
  static restore(tiles: number[]): Puzzle | null {
    const n = Math.sqrt(tiles.length);
    const complete = tiles.every((_, value) => tiles.includes(value));
    return Number.isInteger(n) && n > 1 && complete ? new Puzzle(n, [...tiles]) : null;
  }

  /**
   * A random *solvable* layout: an even permutation of the tiles
   * with the blank in the corner (always solvable), then a random walk of the
   * blank, which preserves solvability and moves the gap off the corner.
   * Replays rebuild boards from here, so any change needs a new replay version.
   */
  static shuffled(n: number, random: () => number = Math.random): Puzzle {
    const count = n * n;
    for (;;) {
      const values = Array.from({ length: count - 1 }, (_, i) => i + 1);
      let swaps = 0;
      for (let i = values.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        if (i !== j) {
          [values[i], values[j]] = [values[j], values[i]];
          swaps++;
        }
      }
      if (swaps % 2 === 1) [values[0], values[1]] = [values[1], values[0]];

      const p = new Puzzle(n, [...values, 0]);
      let last: Dir | null = null;
      for (let step = 0; step < count; step++) {
        const options = (["up", "down", "left", "right"] as Dir[]).filter(
          (d) => d !== (last && OPPOSITE[last]) && p.tileFor(d) >= 0,
        );
        const d = options[Math.floor(random() * options.length)];
        p.moveAt(p.tileFor(d));
        last = d;
      }
      if (p.misplaced() >= Math.ceil(count / 2)) return p;
    }
  }

  row(pos: number): number {
    return Math.floor(pos / this.n);
  }

  col(pos: number): number {
    return pos % this.n;
  }

  /** Position of the tile that would slide in direction `d`, or -1. */
  tileFor(d: Dir): number {
    const { n, blank } = this;
    const r = this.row(blank);
    const c = this.col(blank);
    switch (d) {
      case "up":
        return r < n - 1 ? blank + n : -1;
      case "down":
        return r > 0 ? blank - n : -1;
      case "left":
        return c < n - 1 ? blank + 1 : -1;
      case "right":
        return c > 0 ? blank - 1 : -1;
    }
  }

  /**
   * Index step from the tile at `pos` toward the gap, or 0 if they don't share
   * a row or column (or `pos` isn't a tile).
   */
  stepToBlank(pos: number): number {
    const { n, blank } = this;
    if (pos < 0 || pos === blank) return 0;
    const sign = blank > pos ? 1 : -1;
    if (this.row(pos) === this.row(blank)) return sign;
    if (this.col(pos) === this.col(blank)) return sign * n;
    return 0;
  }

  /** Which corner the gap is in, if it is in one. */
  blankCorner(): Corner | null {
    const last = this.n - 1;
    const r = this.row(this.blank);
    const c = this.col(this.blank);
    if ((r !== 0 && r !== last) || (c !== 0 && c !== last)) return null;
    return `${r === 0 ? "t" : "b"}${c === 0 ? "l" : "r"}`;
  }

  /**
   * Slide the tile at `pos` toward the gap. Any tile sharing a row or column
   * with the gap can move; the tiles between it and the gap travel with it.
   * Returns how many tiles moved (0 when the move is impossible).
   */
  moveAt(pos: number): number {
    const step = this.stepToBlank(pos);
    if (!step) return 0;
    let moved = 0;
    while (this.blank !== pos) {
      const next = this.blank - step;
      this.tiles[this.blank] = this.tiles[next];
      this.tiles[next] = 0;
      this.blank = next;
      moved++;
    }
    return moved;
  }

  misplaced(): number {
    let count = 0;
    for (let i = 0; i < this.tiles.length - 1; i++) if (this.tiles[i] !== i + 1) count++;
    return count;
  }

  /** Total rows and columns between the tiles and where they belong. */
  distance(): number {
    return this.tiles.reduce((sum, tile, pos) => {
      if (!tile) return sum;
      const rows = Math.abs(this.row(tile - 1) - this.row(pos));
      return sum + rows + Math.abs(this.col(tile - 1) - this.col(pos));
    }, 0);
  }

  isSolved(): boolean {
    return this.misplaced() === 0;
  }
}
