import { expect, test } from "vite-plus/test";
import type { Corner } from "../src/puzzle.ts";
import { zoneAt, type ZoneLayout } from "../src/zones.ts";

const layout = (corner: Corner | null = null): ZoneLayout => ({
  width: 400,
  height: 800,
  up: 250,
  down: 550,
  hole: { x: 150, y: 300, side: 80 },
  corner,
});
const sides = (l: ZoneLayout, points: number[][]) =>
  points.map(([x, y]) => zoneAt(l, x, y)).join(" ");

const AREA = [
  [200, 20],
  [200, 780],
  [10, 400],
  [390, 400],
]; // top, bottom, left, right
const HOLE = [
  [190, 305],
  [190, 375],
  [155, 340],
  [225, 340],
];

test("bands, gutters and middle", () => {
  expect(sides(layout(), AREA)).toBe("up down left right");
  // gutters run the full height; the middle splits down the centre
  expect(
    sides(layout(), [
      [10, 10],
      [390, 790],
      [120, 500],
      [280, 500],
    ]),
  ).toBe("left right left right");
});

test("a band that can't move anything splits into left and right", () => {
  const bands = [
    [100, 20],
    [300, 20],
    [100, 780],
    [300, 780],
  ];
  const withHoleAt = (y: number) => ({ ...layout(), hole: { x: 150, y, side: 80 } });
  expect(sides(withHoleAt(210), bands)).toBe("up up left right"); // gap in the top row
  expect(sides(withHoleAt(510), bands)).toBe("left right down down"); // bottom row
  expect(sides(withHoleAt(300), bands)).toBe("up up down down");
});

test("the empty slot pulls a tile in from the side you press", () => {
  expect(sides(layout(), HOLE)).toBe("down up right left");
});

test.each([
  ["tl", "up left left up", "left up up left"],
  ["tr", "up right up right", "right up right up"],
  ["bl", "left down left down", "down left down left"],
  ["br", "right down down right", "down right right down"],
] as const)("gap in corner %s: every side moves something", (corner, area, hole) => {
  expect(sides(layout(corner), AREA)).toBe(area);
  expect(sides(layout(corner), HOLE)).toBe(hole);
});
