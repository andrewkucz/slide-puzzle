import "./style.css";
import { trackStart, trackWin } from "./analytics.ts";
import { BoardView } from "./board.ts";
import { formatSeconds, formatTime, GameClock } from "./clock.ts";
import { createZoneOverlay } from "./debug-zones.ts";
import { TileDrag } from "./drag.ts";
import {
  claimPlace,
  finishGame as submitGame,
  keepBoard,
  latestBoard,
  loadBoard,
  prepareGame,
  startGame,
  takeGame,
} from "./leaderboard/api.ts";
import { Initials } from "./leaderboard/initials.ts";
import { renderTable } from "./leaderboard/table.ts";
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
import {
  getBest,
  getGame,
  getName,
  getSize,
  recordResult,
  setGame,
  setName,
  setSize,
  SIZES,
} from "./storage.ts";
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
const continueTimeEl = $("#continue-time");
const playBtn = $<HTMLButtonElement>("#play");
const restartBtn = $<HTMLButtonElement>("#restart");
const winDialog = $<HTMLDialogElement>("#win");
const confirmDialog = $<HTMLDialogElement>("#confirm");
const leadersDialog = $<HTMLDialogElement>("#leaders");
const leadersList = $("#leaders-list");
const leadersNote = $("#leaders-note");
const rankNote = $("#rank-note");
const entryEl = $("#entry");
const claimBtn = $<HTMLButtonElement>("#claim");
const againBtn = $<HTMLButtonElement>("#again");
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
/** Waiting for the server to pick a board. */
let dealing = false;

const shuffles = new ShuffleLimit();

const board = new BoardView($("#board"), area);
const drag = new TileDrag(area, board, move);
const showLogo = createLogo($("#logo"));
const initials = new Initials($("#initials"));
const drawZones = SHOW_ZONES ? createZoneOverlay(area) : null;

/* ───────────── timer ───────────── */

let timer = 0;
let frame = 0;

/**
 * Shows the time and keeps it going, in tenths on the game screen and seconds on
 * the menu. It wakes once per change rather than every frame, as setting the text costs a layout even when it hasn't changed. Going
 * through a frame pauses it in a hidden tab and catches up as soon as it's shown.
 */
function renderTime() {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  const { elapsed } = clock;
  // Nothing to show on the menu until the first move.
  const started = clock.startedAt !== null;
  if (game.hidden) continueTimeEl.textContent = started ? ` · ${formatSeconds(elapsed)}` : "";
  else timeEl.textContent = formatTime(elapsed);
  if (!clock.running) return;
  const step = game.hidden ? 1000 : 100;
  timer = window.setTimeout(
    () => {
      frame = requestAnimationFrame(renderTime);
    },
    step - (elapsed % step),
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
  restartBtn.ariaLabel = `New game${wait}`;
}

function saveGame() {
  setGame({ tiles: puzzle.tiles, moves, startedAt: clock.startedAt, log: log ?? undefined });
}

async function newGame() {
  if (dealing) return;
  dealing = true;
  leaveBoard();
  const dealt = await takeGame();
  dealing = false;
  // Without the server the game still works, it just isn't ranked.
  const seed = dealt?.seed ?? newSeed();
  log = { n: size, seed, steps: [], dealtAt: Date.now(), id: dealt?.id };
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
  else void newGame();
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
  if (puzzle.isSolved() || dealing) return false;
  const count = puzzle.moveAt(pos);
  if (!count) return false;

  moves += count;
  movesEl.textContent = String(moves);
  const now = Date.now();
  if (clock.startedAt === null) {
    trackStart(puzzle.n);
    if (log?.id) startGame(log.id);
  }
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
  const replay = (log && encodeReplay(log)) ?? undefined;
  const beat = recordResult(puzzle.n, time, moves, replay);
  void rankGame(log?.id, replay);
  $("#win-time").textContent = formatTime(time);
  $("#win-moves").textContent = String(moves);
  $("#win-time-best").classList.toggle("earned", beat.time);
  $("#win-moves-best").classList.toggle("earned", beat.moves);
  winTimer = window.setTimeout(() => openDialog(winDialog), board.celebrate());
}

/* ───────────── leaderboard ───────────── */

/** Shows `note` on the win dialog, and the name entry if there's a place to claim. */
function renderRank(note: string, canClaim = false) {
  rankNote.textContent = note;
  entryEl.hidden = !canClaim;
  againBtn.classList.toggle("primary", !canClaim);
  againBtn.classList.toggle("ghost", canClaim);
}

/** Sends a finished game to be checked. Usually back before the win dialog opens. */
async function rankGame(id: string | undefined, replay: string | undefined) {
  if (!id || !replay) {
    renderRank("Not ranked, as this game started offline");
    return;
  }
  renderRank("Checking the leaderboard…");
  const result = await submitGame(id, replay);
  if (log?.id !== id) return; // already on to another game
  if (!result.ok) {
    const unverified = result.error === "unverified" || result.error === "unknown-game";
    renderRank(
      unverified
        ? "Not ranked, as this time couldn't be verified"
        : "Couldn't reach the leaderboard",
    );
  } else if (result.data.place === null) {
    renderRank("No new leaderboard place this time");
  } else {
    initials.value = getName();
    renderRank(`You're #${result.data.place} in the world!`, true);
  }
}

async function claim() {
  const id = log?.id;
  if (!id) return;
  const name = initials.value;
  const { n } = puzzle;
  claimBtn.disabled = true;
  const result = await claimPlace(id, name);
  claimBtn.disabled = false;
  if (log?.id !== id) return;
  if (result.ok) {
    setName(name);
    const { place, entries } = result.data;
    keepBoard(n, { entries });
    renderRank(`${name} is #${place} on the leaderboard`);
    openLeaders(n);
    renderTable(leadersList, entries, place);
  } else if (result.error === "too-many") {
    renderRank("Too many new players from your network today");
  } else if (result.error === "unknown-game") {
    renderRank("This place can't be claimed any more");
  } else {
    renderRank("Couldn't save. Try again?", true);
  }
}

/** Opens the leaderboard with its places still blank. */
function openLeaders(n: number) {
  $("#leaders-title").textContent = `Top ${n} × ${n} times`;
  leadersNote.textContent = "Each player's best";
  renderTable(leadersList, []);
  openDialog(leadersDialog);
}

/** Shows the newest leaderboard we have. False if there isn't one yet. */
function renderLeaders(n: number): boolean {
  const latest = latestBoard(n);
  if (!latest) return false;
  renderTable(leadersList, latest.entries);
  leadersNote.textContent = latest.entries.length
    ? "Each player's best"
    : "No times yet. Be the first!";
  return true;
}

/** Usually loaded by the menu already. An older one is shown while it updates. */
async function showLeaders() {
  const n = size;
  openLeaders(n);
  renderLeaders(n);
  await loadBoard(n);
  if (!leadersDialog.open || n !== size) return;
  if (!renderLeaders(n)) leadersNote.textContent = "Couldn't load the leaderboard";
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
  void loadBoard(size); // so it's ready if the leaderboard is opened
  $("#continue-size").textContent = `${puzzle.n} × ${puzzle.n}`;
  renderShuffleButtons();
  const best = getBest(size);
  $("#best-time").textContent = best.time === undefined ? "—" : formatTime(best.time);
  $("#best-moves").textContent = best.moves === undefined ? "—" : String(best.moves);
}

function openMenu() {
  leaveBoard();
  renderMenu();
  show(menu);
  renderTime();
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
againBtn.addEventListener("click", () => void newGame());
$("#confirm-yes").addEventListener("click", () => void newGame());
claimBtn.addEventListener("click", () => void claim());
$("#open-leaders").addEventListener("click", () => void showLeaders());
$("#leaders-close").addEventListener("click", () => leadersDialog.close());
$("#confirm-no").addEventListener("click", () => {
  confirmDialog.close();
  if (game.hidden) continueGame();
});
// Tapping outside closes it too. Not `click`, as touches outside buttons don't
// send one (see page zoom).
for (const dialog of [confirmDialog, leadersDialog]) {
  dialog.addEventListener("pointerup", (e) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const inside =
      e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
    if (e.target === dialog && !inside) dialog.close();
  });
}

// Fires when the game screen is shown, and on rotation or window resizes.
new ResizeObserver(() => {
  if (!game.hidden) drawZones?.(board.zoneLayout());
}).observe(area);

renderMenu();
renderTime();
prepareGame();
