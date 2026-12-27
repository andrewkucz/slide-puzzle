import type { Corner, Dir } from "./puzzle.ts";

/** Full-height left / right strips, as a fraction of the width. */
export const GUTTER = 0.15;

/** Where things sit, in px from the game area's top-left corner. */
export interface ZoneLayout {
  width: number;
  height: number;
  /** The up zone ends and the down zone starts mid-way through the outer rows. */
  up: number;
  down: number;
  /** The empty slot's square. */
  hole: { x: number; y: number; side: number };
  /** Set when the empty slot is in a corner. */
  corner: Corner | null;
}

/** Four triangles split by an X. Coordinates are fractions (0..1). */
function crossZone(fx: number, fy: number): Dir {
  if (Math.abs(fy - 0.5) > Math.abs(fx - 0.5)) return fy < 0.5 ? "up" : "down";
  return fx < 0.5 ? "left" : "right";
}

/**
 * With the gap in a corner only two directions can move, so the space is halved
 * by the diagonal through that corner. Each working side keeps its meaning and
 * takes over the dead side next to it, so every tap moves a tile.
 */
function cornerZone(corner: Corner, fx: number, fy: number): Dir {
  const top = corner[0] === "t";
  const left = corner[1] === "l";
  const above = fy < (top === left ? fx : 1 - fx);
  if (above === top) return top ? "up" : "down";
  return left ? "left" : "right";
}

export function inHole({ hole }: ZoneLayout, x: number, y: number): boolean {
  return x >= hole.x && x <= hole.x + hole.side && y >= hole.y && y <= hole.y + hole.side;
}

/**
 * Whether anything can slide up or down. With the gap in the bottom row nothing
 * can go up, and in the top row nothing can go down.
 */
export function openBands({ up, down, hole }: ZoneLayout): { up: boolean; down: boolean } {
  return { up: hole.y + hole.side < down, down: hole.y > up };
}

/** Which way a tap at (x, y) slides. */
export function zoneAt(layout: ZoneLayout, x: number, y: number): Dir {
  const { width, height, up, down, hole, corner } = layout;

  if (inHole(layout, x, y)) {
    // Inside the empty slot you press the side to pull a tile in from, the
    // opposite of the zones around it, so mirror the point through the centre.
    const fx = 1 - (x - hole.x) / hole.side;
    const fy = 1 - (y - hole.y) / hole.side;
    return corner ? cornerZone(corner, fx, fy) : crossZone(fx, fy);
  }

  if (corner) return cornerZone(corner, x / width, y / height);

  // A blocked band falls through, so its two halves slide left and right instead.
  const open = openBands(layout);
  const inGutter = x < width * GUTTER || x > width * (1 - GUTTER);
  if (!inGutter && open.up && y < up) return "up";
  if (!inGutter && open.down && y > down) return "down";
  return x < width / 2 ? "left" : "right";
}
