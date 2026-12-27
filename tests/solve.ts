import { Puzzle } from "../src/puzzle.ts";

interface Node {
  tiles: number[];
  moved: number;
  cost: number;
  from: Node | null;
}

/** Positions to tap to solve a 4 × 4 board. Quick, not optimal. */
export function solve(start: Puzzle): number[] {
  const distance = (tiles: number[]) =>
    tiles.reduce((sum, v, pos) => {
      if (!v) return sum;
      const rows = Math.abs(start.row(v - 1) - start.row(pos));
      return sum + rows + Math.abs(start.col(v - 1) - start.col(pos));
    }, 0);
  const queue: Node[][] = [];
  const add = (node: Node) => (queue[node.cost + 5 * distance(node.tiles)] ??= []).push(node);
  const seen = new Set([start.tiles.join()]);
  add({ tiles: [...start.tiles], moved: -1, cost: 0, from: null });
  for (;;) {
    const node = queue.find((bucket) => bucket?.length)!.pop()!;
    const puzzle = Puzzle.restore(node.tiles)!;
    if (puzzle.isSolved()) {
      const path: number[] = [];
      for (let at: Node = node; at.from; at = at.from) path.unshift(at.moved);
      return path;
    }
    for (const dir of ["up", "down", "left", "right"] as const) {
      const next = Puzzle.restore(node.tiles)!;
      const moved = next.tileFor(dir);
      if (!next.moveAt(moved) || seen.has(next.tiles.join())) continue;
      seen.add(next.tiles.join());
      add({ tiles: next.tiles, moved, cost: node.cost + 1, from: node });
    }
  }
}
