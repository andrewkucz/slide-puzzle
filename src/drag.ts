import type { BoardView } from "./board.ts";
import type { Puzzle } from "./puzzle.ts";
import type { Input } from "./replay/replay.ts";

const DRAG_START = 6; // px along the tile's path before a press becomes a drag
const SWIPE_AWAY = 14; // px across it before a press stops counting as a tap
const COMMIT = 0.4; // fraction of a slot that completes the move on release
const FLICK = 0.35; // px/ms that completes it regardless of distance
const FLICK_WINDOW = 80; // ms; an older last movement means the finger had stopped

interface Press {
  pointer: number;
  pos: number;
  /** The held tile and any between it and the gap; they move together. */
  line: HTMLElement[];
  axis: "x" | "y";
  /** Which way the gap is along the axis. */
  sign: 1 | -1;
  startX: number;
  startY: number;
  pitch: number;
  /** Travel toward the gap, 0..pitch. */
  offset: number;
  /** px/ms toward the gap. */
  velocity: number;
  movedAt: number;
  isTap: boolean;
  /** False if a script made the event rather than a person. */
  trusted: boolean;
}

type OnMove = (pos: number, input: Input) => void;

/** Lets a tile that can move be tapped, dragged or flicked toward the gap. */
export class TileDrag {
  private readonly area: HTMLElement;
  private readonly board: BoardView;
  private readonly onMove: OnMove;
  private press: Press | null = null;

  constructor(area: HTMLElement, board: BoardView, onMove: OnMove) {
    this.area = area;
    this.board = board;
    this.onMove = onMove;
    area.addEventListener("pointermove", (e) => this.track(e));
    area.addEventListener("pointerup", (e) => this.release(e));
    area.addEventListener("pointercancel", (e) => {
      if (e.pointerId === this.press?.pointer) this.cancel();
    });
  }

  /** A tile is being dragged, as opposed to just pressed. */
  get dragging(): boolean {
    return this.press !== null && !this.press.isTap;
  }

  /** Starts a press on the tile at `pos`, which must be in line with the gap. */
  begin(e: PointerEvent, puzzle: Puzzle, pos: number): void {
    const step = puzzle.stepToBlank(pos);
    const line: HTMLElement[] = [];
    for (let p = pos; p !== puzzle.blank; p += step) line.push(this.board.tileAt(p));
    this.press = {
      pointer: e.pointerId,
      pos,
      line,
      axis: Math.abs(step) === 1 ? "x" : "y",
      sign: step > 0 ? 1 : -1,
      startX: e.clientX,
      startY: e.clientY,
      pitch: this.board.metrics().pitch,
      offset: 0,
      velocity: 0,
      movedAt: e.timeStamp,
      isTap: true,
      trusted: e.isTrusted,
    };
    this.area.setPointerCapture(e.pointerId);
  }

  /** Plays a held tap now, so a second finger landing early doesn't lose it. */
  flushTap(): void {
    if (this.press?.isTap) this.finish(true);
  }

  /** Lets go of the tiles; CSS transitions carry them back to their slots. */
  cancel(): void {
    this.finish(false);
  }

  private track(e: PointerEvent): void {
    const { press } = this;
    if (e.pointerId !== press?.pointer) return;
    const dx = e.clientX - press.startX;
    const dy = e.clientY - press.startY;
    const [along, across] = press.axis === "x" ? [dx, dy] : [dy, dx];
    if (press.isTap && Math.abs(along) < DRAG_START && Math.abs(across) < SWIPE_AWAY) return;
    press.isTap = false;

    const offset = Math.min(Math.max(along * press.sign, 0), press.pitch);
    const dt = e.timeStamp - press.movedAt;
    if (dt > 0) press.velocity = (offset - press.offset) / dt;
    press.offset = offset;
    press.movedAt = e.timeStamp;

    for (const tile of press.line) {
      tile.classList.add("dragging");
      tile.style.setProperty(`--d${press.axis}`, `${offset * press.sign}px`);
    }
  }

  private release(e: PointerEvent): void {
    const { press } = this;
    if (e.pointerId !== press?.pointer) return;
    const flick = e.timeStamp - press.movedAt < FLICK_WINDOW ? press.velocity : 0;
    const farEnough = press.offset > press.pitch * COMMIT && flick > -FLICK;
    this.finish(press.isTap || flick > FLICK || farEnough);
  }

  private finish(commit: boolean): void {
    const { press } = this;
    if (!press) return;
    this.press = null;
    for (const tile of press.line) {
      tile.classList.remove("dragging");
      tile.style.removeProperty(`--d${press.axis}`);
    }
    if (!commit) return;
    this.onMove(press.pos, press.trusted ? (press.isTap ? "tile" : "drag") : "script");
  }
}
