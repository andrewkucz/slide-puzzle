import { SIZES } from "./storage.ts";

const LARGEST = Math.max(...SIZES);

/**
 * A tiny board. It always holds the largest grid; smaller ones are zoomed in, so
 * the extra rows and columns sit outside the frame and slide in when needed.
 * Slots count from the bottom right corner, which the zoom keeps still: the empty
 * slot and the moving tile beside it are the same two slots at every size.
 * Returns a function that zooms to a size.
 */
export function createLogo(el: HTMLElement): (n: number) => void {
  // Slot 0 is the empty one.
  for (let slot = 1; slot < LARGEST ** 2; slot++) {
    const tile = document.createElement("i");
    tile.classList.toggle("mover", slot === 1);
    tile.style.setProperty("--col", String(slot % LARGEST));
    tile.style.setProperty("--row", String(Math.floor(slot / LARGEST)));
    el.append(tile);
  }

  let shown = 0;
  return (n) => {
    if (n === shown) return;
    // The ripple starts wherever tiles are heading, so they don't run into others.
    el.classList.toggle("zoom-in", n < shown);
    shown = n;
    el.style.setProperty("--n", String(n));
  };
}
