import "./style.css";
import { trackStart, trackWin } from "./analytics.ts";
import { BoardView } from "./board.ts";
import { formatTime, GameClock } from "./clock.ts";
import { createZoneOverlay } from "./debug-zones.ts";
import { TileDrag } from "./drag.ts";
import { createLogo } from "./logo.ts";
import { animate, EASE_OUT, toward } from "./motion.ts";
import { Puzzle, type Dir } from "./puzzle.ts";
import {
  addStep,
  deal,
  encodeReplay,
  type GameLog,
  type Input,
  playThrough,
} from "./replay/replay.ts";
import { newSeed } from "./replay/seed.ts";
import { ShuffleLimit } from "./shuffle-limit.ts";
import { getBest, getGame, getSize, recordResult, setGame, setSize, SIZES } from "./storage.ts";
import { inHole, zoneAt } from "./zones.ts";

/** Debug: draws the tap zones on screen. */
const SHOW_ZONES = false;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const menu = $("#menu");
const game = $("#game");
const area = $("#area");
const movesEl = $("#moves");
const timeEl = $("#time");
const hint = $("#hint");
const continueBtn = $<HTMLButtonElement>("#continue");
const playBtn = $<HTMLButtonElement>("#play");
const restartBtn = $<HTMLButtonElement>("#restart");
const winDialog = $<HTMLDialogElement>("#win");
const confirmDialog = $<HTMLDialogElement>("#confirm");
const sizeButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-size]")];

const saved = getGame();
const restored = saved && Puzzle.restore(saved.tiles);

/** Board size for the next new game. */
let size = getSize();
let puzzle = restored ?? Puzzle.solved(size);
let moves = restored ? saved.moves : 0;
let clock = new GameClock(restored ? saved.startedAt : null);
/** Records the game so it can be replayed. Null if it was saved without one. */
let log: GameLog | null = restoreLog();
let winTimer = 0;
let waitTimer = 0;

const shuffles = new ShuffleLimit();

const board = new BoardView($("#board"), area);
const drag = new TileDrag(area, board, move);
const showLogo = createLogo($("#logo"));
const drawZones = SHOW_ZONES ? createZoneOverlay(area) : null;

/* ───────────── timer ───────────── */

let timer = 0;
let frame = 0;

/**
 * Shows the time and keeps it going. It wakes once per tenth rather than every
 * frame, as setting the text costs a layout even when it hasn't changed. Going
 * through a frame pauses it in a hidden tab and catches up as soon as it's shown.
 */
function renderTime() {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  const { elapsed } = clock;
  timeEl.textContent = formatTime(elapsed);
  if (!clock.running || game.hidden) return;
  timer = window.setTimeout(
    () => {
      frame = requestAnimationFrame(renderTime);
    },
    100 - (elapsed % 100),
  );
}

/* ───────────── game ───────────── */

/** The saved log, as long as it really leads to the saved board. */
function restoreLog(): GameLog | null {
  if (!restored || !saved.log || !Number.isFinite(saved.log.dealtAt)) return null;
  const same = playThrough(saved.log)?.tiles.join() === restored.tiles.join();
  return same ? saved.log : null;
}

/** There's an unfinished game to go back to. */
function inProgress() {
  return !puzzle.isSolved();
}

/** Shows whether `size` can be dealt, counting down if it can't yet. */
function renderShuffleButtons() {
  clearTimeout(waitTimer);
  const left = shuffles.wait(size);
  if (left > 0) waitTimer = window.setTimeout(renderShuffleButtons, left % 1000 || 1000);
  const seconds = Math.ceil(left / 1000);
  const wait = seconds > 0 ? ` in ${seconds}s` : "";
  playBtn.disabled = restartBtn.disabled = wait !== "";
  playBtn.textContent = (inProgress() ? "New game" : "Play") + wait;
  restartBtn.dataset.wait = wait && String(seconds);
  restartBtn.ariaLabel = `New shuffle${wait}`;
}

function saveGame() {
  setGame({ tiles: puzzle.tiles, moves, startedAt: clock.startedAt, log: log ?? undefined });
}

function newGame() {
  leaveBoard();
  log = { n: size, seed: newSeed(), steps: [], dealtAt: Date.now() };
  puzzle = deal(log.n, log.seed);
  moves = 0;
  clock = new GameClock();
  saveGame();
  shuffles.use(size);
  openBoard();
}

function continueGame() {
  size = puzzle.n;
  setSize(size);
  openBoard();
}

/** Shows the current game. */
function openBoard() {
  if (game.hidden) show(game);
  movesEl.textContent = String(moves);
  renderShuffleButtons();
  renderTime();
  board.show(puzzle);
  drawZones?.(board.zoneLayout());
}

/** Deals a new board, asking first if that would lose a game. */
function requestNewGame() {
  drag.cancel();
  // The timer keeps running, so the dialog can't be used as a pause.
  if (inProgress()) openDialog(confirmDialog);
  else newGame();
}

/** Stops anything still in flight on the current board. */
function leaveBoard() {
  drag.cancel();
  clearTimeout(winTimer);
  winDialog.close();
  confirmDialog.close();
}

/** Slides the tile at `pos`, and any between it and the gap. */
function move(pos: number, input: Input): boolean {
  if (puzzle.isSolved()) return false;
  const count = puzzle.moveAt(pos);
  if (!count) return false;

  moves += count;
  movesEl.textContent = String(moves);
  const now = Date.now();
  if (clock.startedAt === null) trackStart(puzzle.n);
  clock.start(now);
  if (log) addStep(log, pos, input, now);
  renderTime();
  board.layout();
  drawZones?.(board.zoneLayout());
  navigator.vibrate?.(5);
  if (puzzle.isSolved()) finishGame(now);
  else saveGame();
  return true;
}

/** Slides whichever tile can move in `dir`. False if none can. */
function slide(dir: Dir, input: Input): boolean {
  drag.cancel();
  flashCue(dir);
  return move(puzzle.tileFor(dir), input);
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

function finishGame(now: number) {
  clock.stop(now);
  renderTime();
  shuffles.reset(puzzle.n);
  renderShuffleButtons();
  setGame(null);

  const time = clock.elapsed;
  trackWin(puzzle.n, time, moves);
  const beat = recordResult(puzzle.n, time, moves, (log && encodeReplay(log)) ?? undefined);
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
  else slide(zoneAt(layout, x, y), e.isTrusted ? "zone" : "script");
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
  if (game.hidden || puzzle.isSolved() || winDialog.open || confirmDialog.open) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const dir = KEY_DIRS[e.key.toLowerCase()];
  if (!dir) return;
  e.preventDefault();
  // Only keys get a nudge when nothing can move; on touch it felt like a telling-off.
  if (!slide(dir, e.isTrusted ? "key" : "script")) board.bump(dir);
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
  showLogo(size);
  menu.style.setProperty("--size-index", String(SIZES.indexOf(size)));
  for (const b of sizeButtons) b.ariaChecked = String(Number(b.dataset.size) === size);
  continueBtn.hidden = !inProgress();
  continueBtn.textContent = `Continue ${puzzle.n} × ${puzzle.n}`;
  playBtn.classList.toggle("primary", !inProgress());
  playBtn.classList.toggle("ghost", inProgress());
  renderShuffleButtons();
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

continueBtn.addEventListener("click", continueGame);
playBtn.addEventListener("click", requestNewGame);
restartBtn.addEventListener("click", requestNewGame);
$("#back").addEventListener("click", openMenu);
$("#to-menu").addEventListener("click", openMenu);
$("#again").addEventListener("click", newGame);
$("#confirm-yes").addEventListener("click", newGame);
$("#confirm-no").addEventListener("click", () => {
  confirmDialog.close();
  if (game.hidden) continueGame();
});
// Tapping outside closes it too. Not `click`, as touches outside buttons don't
// send one (see page zoom).
confirmDialog.addEventListener("pointerup", (e) => {
  const { left, right, top, bottom } = confirmDialog.getBoundingClientRect();
  const inside = e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
  if (e.target === confirmDialog && !inside) confirmDialog.close();
});

// Fires when the game screen is shown, and on rotation or window resizes.
new ResizeObserver(() => {
  if (!game.hidden) drawZones?.(board.zoneLayout());
}).observe(area);

renderMenu();
