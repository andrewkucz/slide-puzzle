import "./style.css";
import { BoardView } from "./board.ts";
import { Cooldown } from "./cooldown.ts";
import { createZoneOverlay } from "./debug-zones.ts";
import { TileDrag } from "./drag.ts";
import { animate, EASE_OUT, toward } from "./motion.ts";
import { Puzzle, type Dir } from "./puzzle.ts";
import { formatTime, Stopwatch } from "./stopwatch.ts";
import { getBest, getSize, recordResult, setSize, SIZES } from "./storage.ts";
import { inHole, zoneAt } from "./zones.ts";

/** Debug: draws the tap zones on screen. */
const SHOW_ZONES = false;
const SHUFFLE_COOLDOWN = 10_000;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const menu = $("#menu");
const game = $("#game");
const area = $("#area");
const movesEl = $("#moves");
const timeEl = $("#time");
const hint = $("#hint");
const playBtn = $<HTMLButtonElement>("#play");
const restartBtn = $<HTMLButtonElement>("#restart");
const winDialog = $<HTMLDialogElement>("#win");
const confirmDialog = $<HTMLDialogElement>("#confirm");
const sizeButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-size]")];

let size = getSize();
let puzzle = Puzzle.solved(size);
let moves = 0;
let winTimer = 0;

const board = new BoardView($("#board"), area);
const drag = new TileDrag(area, board, move);
const watch = new Stopwatch();
const drawZones = SHOW_ZONES ? createZoneOverlay(area) : null;

board.show(puzzle);

/* ───────────── timer ───────────── */

let frame = 0;

function renderTime() {
  cancelAnimationFrame(frame);
  timeEl.textContent = formatTime(watch.elapsed);
  if (watch.running) frame = requestAnimationFrame(renderTime);
}

let pausedWhileHidden = false;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pausedWhileHidden = watch.running;
    watch.stop();
  } else if (pausedWhileHidden) {
    pausedWhileHidden = false;
    watch.start();
  }
  renderTime();
});

/* ───────────── game ───────────── */

const cooldown = new Cooldown(SHUFFLE_COOLDOWN, (seconds) => {
  const waiting = seconds > 0;
  playBtn.disabled = restartBtn.disabled = waiting;
  playBtn.textContent = waiting ? `Play in ${seconds}s` : "Play";
  restartBtn.dataset.wait = waiting ? String(seconds) : "";
  restartBtn.ariaLabel = waiting ? `New shuffle in ${seconds}s` : "New shuffle";
});

function newGame() {
  leaveBoard();
  watch.reset();
  renderTime();
  moves = 0;
  movesEl.textContent = "0";
  puzzle = Puzzle.shuffled(size);
  board.show(puzzle);
  drawZones?.(board.zoneLayout());
  cooldown.start();
}

/** Stops anything still in flight on the current board. */
function leaveBoard() {
  drag.cancel();
  clearTimeout(winTimer);
  watch.stop();
  winDialog.close();
  confirmDialog.close();
}

/** Slides the tile at `pos`, and any between it and the gap. */
function move(pos: number): boolean {
  if (puzzle.isSolved()) return false;
  const count = puzzle.moveAt(pos);
  if (!count) return false;

  moves += count;
  movesEl.textContent = String(moves);
  watch.start();
  renderTime();
  board.layout();
  drawZones?.(board.zoneLayout());
  navigator.vibrate?.(5);
  if (puzzle.isSolved()) finishGame();
  return true;
}

/** Slides whichever tile can move in `dir`. */
function slide(dir: Dir) {
  if (puzzle.isSolved()) return;
  drag.cancel();
  flashCue(dir);
  if (!move(puzzle.tileFor(dir))) board.bump(dir);
}

function flashCue(dir: Dir) {
  animate(
    $(`.cue[data-dir="${dir}"]`),
    [
      { opacity: 0, transform: "none" },
      { opacity: 0.85, transform: toward(dir, 6), offset: 0.3 },
      { opacity: 0, transform: toward(dir, 10) },
    ],
    { duration: 420, easing: "ease-out" },
  );
}

function finishGame() {
  watch.stop();
  renderTime();
  cooldown.clear();

  const time = watch.elapsed;
  const beat = recordResult(size, time, moves);
  $("#win-time").textContent = formatTime(time);
  $("#win-moves").textContent = String(moves);
  $("#win-time-best").classList.toggle("earned", beat.time);
  $("#win-moves-best").classList.toggle("earned", beat.moves);
  winTimer = window.setTimeout(() => openDialog(winDialog), board.celebrate());
}

/* ───────────── input ───────────── */

const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

area.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  e.preventDefault();

  if (!e.isPrimary && isZoomed()) {
    drag.cancel(); // second finger of a pinch
    return;
  }
  if (drag.dragging) return;
  drag.flushTap();
  if (puzzle.isSolved()) return;

  const rect = area.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const layout = board.zoneLayout();

  // Tiles that can move are tapped or dragged directly. A stuck tile is just a
  // tap on its zone, and one still sliding out of the empty slot doesn't block it.
  const pos = inHole(layout, x, y) ? -1 : board.posOf(e.target);
  if (puzzle.stepToBlank(pos)) drag.begin(e, puzzle, pos);
  else slide(zoneAt(layout, x, y));
});

const KEY_DIRS: Record<string, Dir> = {
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
  w: "up",
  s: "down",
  a: "left",
  d: "right",
};

document.addEventListener("keydown", (e) => {
  if (game.hidden || winDialog.open || confirmDialog.open) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const dir = KEY_DIRS[e.key.toLowerCase()];
  if (!dir) return;
  e.preventDefault();
  slide(dir);
});

/* ───────────── page zoom ───────────── */

// iOS Safari ignores `user-scalable=no` and can still double-tap zoom, so cancel
// the tap's default action too. Buttons are left alone because they need `click`.
document.addEventListener(
  "touchend",
  (e) => {
    if (!(e.target as Element).closest("button")) e.preventDefault();
  },
  { passive: false },
);

// A page can't set its own zoom, so if it does end up zoomed, hand pinching back
// to the browser (see `.zoomed` in the CSS) and say how to get out.
const defaultHint = hint.textContent;
window.visualViewport?.addEventListener("resize", () => {
  const zoomed = isZoomed();
  document.documentElement.classList.toggle("zoomed", zoomed);
  hint.textContent = zoomed ? "Pinch to zoom out" : defaultHint;
});

/* ───────────── screens ───────────── */

function show(screen: HTMLElement) {
  menu.hidden = screen !== menu;
  game.hidden = screen !== game;
  animate(
    screen,
    [
      { opacity: 0, transform: "scale(0.98)" },
      { opacity: 1, transform: "none" },
    ],
    { duration: 260, easing: EASE_OUT },
  );
}

/** Focuses the dialog itself, so no button opens with a focus ring on it. */
function openDialog(dialog: HTMLDialogElement) {
  dialog.showModal();
  dialog.focus();
}

function renderMenu() {
  menu.style.setProperty("--size-index", String(SIZES.indexOf(size)));
  for (const b of sizeButtons) b.ariaChecked = String(Number(b.dataset.size) === size);
  const best = getBest(size);
  $("#best-time").textContent = best.time === undefined ? "—" : formatTime(best.time);
  $("#best-moves").textContent = best.moves === undefined ? "—" : String(best.moves);
}

function openMenu() {
  leaveBoard();
  renderMenu();
  show(menu);
}

for (const b of sizeButtons) {
  b.addEventListener("click", () => {
    size = Number(b.dataset.size);
    setSize(size);
    renderMenu();
  });
}

playBtn.addEventListener("click", () => {
  show(game);
  newGame();
});
restartBtn.addEventListener("click", () => {
  drag.cancel();
  // Nothing to lose once it's solved. Otherwise ask, and keep the timer running
  // so the dialog can't be used as a pause.
  if (puzzle.isSolved()) newGame();
  else openDialog(confirmDialog);
});
$("#back").addEventListener("click", openMenu);
$("#to-menu").addEventListener("click", openMenu);
$("#again").addEventListener("click", newGame);
$("#confirm-yes").addEventListener("click", newGame);
$("#confirm-no").addEventListener("click", () => confirmDialog.close());

// Fires when the game screen is shown, and on rotation or window resizes.
new ResizeObserver(() => {
  if (!game.hidden) drawZones?.(board.zoneLayout());
}).observe(area);

renderMenu();
