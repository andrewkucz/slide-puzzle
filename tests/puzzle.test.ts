import { describe, expect, test } from "vite-plus/test";
import { Puzzle, type Dir } from "../src/puzzle.ts";

function solvable(p: Puzzle): boolean {
  const values = p.tiles.filter(Boolean);
  let inversions = 0;
  values.forEach((a, i) => values.slice(i + 1).forEach((b) => (inversions += a > b ? 1 : 0)));
  if (p.n % 2) return inversions % 2 === 0;
  return (inversions + p.n - p.row(p.blank)) % 2 === 1;
}

describe.each([4, 5, 6])("%i × %i", (n) => {
  test("shuffles are complete, solvable and unsolved", () => {
    for (let i = 0; i < 300; i++) {
      const p = Puzzle.shuffled(n);
      expect(p.tiles.toSorted((a, b) => a - b)).toEqual([...Array(n * n).keys()]);
      expect(p.tiles[p.blank]).toBe(0);
      expect(solvable(p)).toBe(true);
      expect(p.isSolved()).toBe(false);
    }
  });

  test("a whole line slides at once and can slide back", () => {
    const p = Puzzle.solved(n);
    const last = n * n - 1;
    expect(p.moveAt(last - (n - 1))).toBe(n - 1);
    expect(p.blankCorner()).toBe("bl");
    expect(p.isSolved()).toBe(false);
    expect(p.moveAt(last)).toBe(n - 1);
    expect(p.isSolved()).toBe(true);
  });
});

test("tiles out of line with the gap, the gap itself and -1 can't move", () => {
  const p = Puzzle.solved(4);
  for (const pos of [0, 15, -1]) expect(p.moveAt(pos)).toBe(0);
  expect(p.isSolved()).toBe(true);
});

test("tileFor picks the tile that travels in that direction", () => {
  const p = Puzzle.solved(4);
  const at = (d: Dir) => p.tileFor(d);
  expect([at("up"), at("down"), at("left"), at("right")]).toEqual([-1, 11, -1, 14]);
});

test("restore accepts a saved board and rejects broken ones", () => {
  const p = Puzzle.shuffled(5);
  const copy = Puzzle.restore(p.tiles);
  expect(copy).toEqual(p);
  copy!.moveAt(copy!.tileFor("up") >= 0 ? copy!.tileFor("up") : copy!.tileFor("down"));
  expect(copy!.tiles).not.toEqual(p.tiles);
  expect(Puzzle.restore([1, 2, 3])).toBeNull();
  expect(Puzzle.restore([1, 1, 2, 0])).toBeNull();
  expect(Puzzle.restore([])).toBeNull();
});
