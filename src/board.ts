import { animate, EASE_OUT, EASE_POP, motionReduced, toward } from "./motion.ts";
import { Puzzle, type Dir } from "./puzzle.ts";
import type { ZoneLayout } from "./zones.ts";

/** Draws a puzzle. It never changes the puzzle itself. */
export class BoardView {
  readonly el: HTMLElement;
  private readonly area: HTMLElement;
  private puzzle = Puzzle.solved(4);
  /** Tile elements by number; index 0 is unused. */
  private tiles: HTMLElement[] = [];

  constructor(el: HTMLElement, area: HTMLElement) {
    this.el = el;
    this.area = area;
  }

  /** Shows a new puzzle, popping the tiles in as a diagonal wave. */
  show(puzzle: Puzzle): void {
    this.puzzle = puzzle;
    this.el.classList.remove("solved");
    this.el.style.setProperty("--n", String(puzzle.n));
    this.tiles = [];
    for (let value = 1; value < puzzle.tiles.length; value++) this.tiles[value] = makeTile(value);
    this.el.replaceChildren(...this.tiles.slice(1));
    this.layout();

    puzzle.tiles.forEach((value, pos) => {
      if (!value) return;
      animate(
        faceOf(this.tiles[value]),
        [
          { opacity: 0, transform: "scale(0.6)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        {
          duration: 380,
          delay: (puzzle.row(pos) + puzzle.col(pos)) * 28,
          easing: EASE_POP,
          fill: "backwards",
        },
      );
    });
  }

  /** Puts every tile at its current position; CSS transitions do the sliding. */
  layout(): void {
    this.puzzle.tiles.forEach((value, pos) => {
      if (value) this.place(this.tiles[value], pos);
    });
  }

  tileAt(pos: number): HTMLElement {
    return this.tiles[this.puzzle.tiles[pos]];
  }

  /** Board position of the tile an event landed on, or -1. */
  posOf(target: EventTarget | null): number {
    const tile = (target as Element | null)?.closest<HTMLElement>(".tile");
    return tile ? this.puzzle.tiles.indexOf(Number(tile.dataset.value)) : -1;
  }

  /** Distance between neighbouring slots, and the gap between them. */
  metrics(): { pitch: number; gap: number } {
    // offset* ignores transforms, so animations in flight don't skew the result.
    // Dividing the whole board avoids piling up per-tile rounding.
    const gap = this.tiles[1].offsetLeft;
    return { gap, pitch: (this.el.offsetWidth - gap) / this.puzzle.n };
  }

  zoneLayout(): ZoneLayout {
    const { puzzle, el, area } = this;
    const { pitch, gap } = this.metrics();
    const side = pitch - gap;
    const middle = gap + side / 2;
    return {
      width: area.clientWidth,
      height: area.clientHeight,
      up: el.offsetTop + middle,
      down: el.offsetTop + el.offsetHeight - middle,
      hole: {
        x: el.offsetLeft + gap + puzzle.col(puzzle.blank) * pitch,
        y: el.offsetTop + gap + puzzle.row(puzzle.blank) * pitch,
        side,
      },
      corner: puzzle.blankCorner(),
    };
  }

  /** Nothing can slide that way: nudge the board to say so. */
  bump(dir: Dir): void {
    animate(
      this.el,
      [{ transform: "none" }, { transform: toward(dir, 5), offset: 0.35 }, { transform: "none" }],
      { duration: 220, easing: EASE_OUT },
    );
  }

  /**
   * Drops the missing tile into place, then ripples the board.
   * Returns how long that takes in ms.
   */
  celebrate(): number {
    const { n } = this.puzzle;
    const last = makeTile(n * n);
    this.place(last, n * n - 1);
    this.el.append(last);
    this.el.classList.add("solved");

    animate(
      faceOf(last),
      [
        { opacity: 0, transform: "scale(0.5)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 320, delay: 140, easing: EASE_POP, fill: "backwards" },
    );
    [...this.tiles.slice(1), last].forEach((tile, pos) => {
      animate(
        faceOf(tile),
        [
          { transform: "scale(1)" },
          { transform: "scale(1.09)", offset: 0.4 },
          { transform: "scale(1)" },
        ],
        {
          duration: 420,
          delay: 380 + (this.puzzle.row(pos) + this.puzzle.col(pos)) * 45,
          easing: "ease-in-out",
        },
      );
    });
    return motionReduced() ? 200 : 880 + (n - 1) * 2 * 45;
  }

  private place(tile: HTMLElement, pos: number): void {
    tile.style.setProperty("--x", String(this.puzzle.col(pos)));
    tile.style.setProperty("--y", String(this.puzzle.row(pos)));
  }
}

function makeTile(value: number): HTMLElement {
  const tile = document.createElement("div");
  tile.className = "tile";
  tile.dataset.value = String(value);
  const face = document.createElement("span");
  face.className = "face";
  face.textContent = String(value);
  tile.append(face);
  return tile;
}

const faceOf = (tile: HTMLElement): Element => tile.firstElementChild!;
