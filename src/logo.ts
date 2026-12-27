import { SIZES } from "./storage.ts";

const LARGEST = Math.max(...SIZES);

/**
 * A tiny board. It always holds the largest grid; smaller ones are zoomed in, so
 * the extra rows and columns sit outside the frame and slide in when needed.
 * Returns a function that zooms to a size.
 */
export function createLogo(el: HTMLElement): (n: number) => void {
  const cells = Array.from({ length: LARGEST ** 2 }, (_, i) =>
    makeCell(i % LARGEST, Math.floor(i / LARGEST)),
  );
  const mover = makeCell(0, 0);
  mover.className = "mover";
  el.append(...cells, mover);

  let shown = 0;
  return (n) => {
    if (n === shown) return;
    // The ripple starts wherever tiles are heading, so they don't run into others.
    el.classList.toggle("zoom-in", n < shown);
    shown = n;
    el.style.setProperty("--n", String(n));
    // The moving tile slides between the last two slots of the bottom row.
    const last = (n - 1) * LARGEST + n - 1;
    cells.forEach((cell, i) => cell.classList.toggle("empty", i === last || i === last - 1));
    place(mover, n - 2, n - 1);
    holdSlide(mover);
  };
}

/**
 * Restarts the pause the tile is in, so it doesn't slide in the middle of a zoom.
 * The pauses are the flat parts of the logo-slide keyframes.
 */
function holdSlide(mover: HTMLElement): void {
  const loop = mover.getAnimations({ subtree: true }).find((a) => a instanceof CSSAnimation);
  const timing = loop?.effect?.getComputedTiming();
  if (!loop || typeof timing?.progress !== "number") return;
  const { progress, duration } = timing;
  if (progress < 0.35 || progress > 0.95) loop.currentTime = 0;
  else if (progress > 0.45 && progress < 0.85) loop.currentTime = Number(duration) * 0.45;
}

function makeCell(col: number, row: number): HTMLElement {
  const cell = document.createElement("i");
  place(cell, col, row);
  return cell;
}

function place(cell: HTMLElement, col: number, row: number): void {
  cell.style.setProperty("--col", String(col));
  cell.style.setProperty("--row", String(row));
}
