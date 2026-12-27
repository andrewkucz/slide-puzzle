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
  };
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
