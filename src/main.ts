import "./style.css";
import { Puzzle, type Dir } from "./puzzle.ts";
import { getBest, getSize, recordResult, setSize } from "./scores.ts";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const menu = $("#menu");
const game = $("#game");
const area = $("#area");
const board = $("#board");
const movesEl = $("#moves");
const timeEl = $("#time");
const win = $("#win");
const sheet = $(".sheet");
const segButtons = [...document.querySelectorAll<HTMLButtonElement>(".seg button")];

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

let size = getSize();
let puzzle = Puzzle.solved(size);
let tileEls: HTMLElement[] = [];
let moves = 0;
let solved = false;
let winTimer = 0;

/* ───────────── timer ───────────── */

let elapsedBefore = 0; // ms accumulated before the current running stretch
let runningSince = 0; // performance.now() when started, 0 when stopped
let pausedByVisibility = false;
let raf = 0;

const elapsed = () => elapsedBefore + (runningSince ? performance.now() - runningSince : 0);

function formatTime(ms: number): string {
  const tenths = Math.floor(ms / 100);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, "0")}.${tenths % 10}`;
}

function tick() {
  timeEl.textContent = formatTime(elapsed());
  raf = requestAnimationFrame(tick);
}

function startTimer() {
  if (runningSince) return;
  runningSince = performance.now();
  raf = requestAnimationFrame(tick);
}

function stopTimer() {
  if (runningSince) elapsedBefore += performance.now() - runningSince;
  runningSince = 0;
  cancelAnimationFrame(raf);
  timeEl.textContent = formatTime(elapsedBefore);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden && runningSince) {
    stopTimer();
    pausedByVisibility = true;
  } else if (!document.hidden && pausedByVisibility) {
    pausedByVisibility = false;
    startTimer();
  }
});

/* ───────────── board ───────────── */

function newGame() {
  clearTimeout(winTimer);
  stopTimer();
  elapsedBefore = 0;
  pausedByVisibility = false;
  moves = 0;
  solved = false;
  puzzle = Puzzle.shuffled(size);
  movesEl.textContent = "0";
  timeEl.textContent = formatTime(0);
  buildBoard();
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

function buildBoard() {
  board.classList.remove("solved");
  board.style.setProperty("--n", String(size));
  tileEls = [];
  const frag = document.createDocumentFragment();
  for (let v = 1; v < size * size; v++) {
    const tile = makeTile(v);
    tileEls[v] = tile;
    frag.append(tile);
  }
  board.replaceChildren(frag);
  layout();

  // Entrance: tiles pop in as a diagonal wave from the top-left.
  if (!reducedMotion.matches) {
    puzzle.tiles.forEach((v, pos) => {
      if (!v) return;
      tileEls[v].firstElementChild!.animate(
        [
          { opacity: 0, transform: "scale(0.6)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        {
          duration: 380,
          delay: (puzzle.row(pos) + puzzle.col(pos)) * 28,
          easing: "cubic-bezier(0.34, 1.4, 0.64, 1)",
          fill: "backwards",
        },
      );
    });
  }
}

/** Puts every tile at its current position; CSS transitions do the sliding. */
function layout() {
  puzzle.tiles.forEach((v, pos) => {
    if (!v) return;
    const el = tileEls[v];
    el.style.setProperty("--x", String(puzzle.col(pos)));
    el.style.setProperty("--y", String(puzzle.row(pos)));
    el.classList.toggle("home", v === pos + 1);
  });
}

function move(pos: number): boolean {
  if (solved) return false;
  const count = puzzle.moveAt(pos);
  if (!count) return false;
  moves += count;
  movesEl.textContent = String(moves);
  startTimer();
  layout();
  navigator.vibrate?.(5);
  if (puzzle.isSolved()) onSolved();
  return true;
}

const DIR_VEC: Record<Dir, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

function slide(dir: Dir) {
  if (solved) return;
  flashCue(dir);
  if (!move(puzzle.tileFor(dir))) bump(dir);
}

/* ───────────── feedback ───────────── */

function flashCue(dir: Dir) {
  if (reducedMotion.matches) return;
  const cue = area.querySelector<HTMLElement>(`.cue[data-dir="${dir}"]`)!;
  const [dx, dy] = DIR_VEC[dir];
  cue.animate(
    [
      { opacity: 0, transform: "translate(0, 0)" },
      { opacity: 0.85, transform: `translate(${dx * 6}px, ${dy * 6}px)`, offset: 0.3 },
      { opacity: 0, transform: `translate(${dx * 10}px, ${dy * 10}px)` },
    ],
    { duration: 420, easing: "ease-out" },
  );
}

/** Nothing can slide that way: nudge the board to say so. */
function bump(dir: Dir) {
  if (reducedMotion.matches) return;
  const [dx, dy] = DIR_VEC[dir];
  board.animate(
    [
      { transform: "translate(0, 0)" },
      { transform: `translate(${dx * 5}px, ${dy * 5}px)`, offset: 0.35 },
      { transform: "translate(0, 0)" },
    ],
    { duration: 220, easing: EASE_OUT },
  );
}

/** Tapped a tile that isn't in line with the gap. */
function shake(tile: HTMLElement) {
  if (reducedMotion.matches) return;
  tile.firstElementChild!.animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-3px)" },
      { transform: "translateX(3px)" },
      { transform: "translateX(-2px)" },
      { transform: "translateX(0)" },
    ],
    { duration: 260, easing: "ease-out" },
  );
}

/* ───────────── win ───────────── */

function onSolved() {
  solved = true;
  stopTimer();
  const time = elapsedBefore;
  const beat = recordResult(size, time, moves);

  // The missing tile drops into place, then the whole board ripples.
  const last = makeTile(size * size);
  last.classList.add("home", "final");
  last.style.setProperty("--x", String(size - 1));
  last.style.setProperty("--y", String(size - 1));
  board.append(last);
  board.classList.add("solved");

  const motion = !reducedMotion.matches;
  if (motion) {
    last.firstElementChild!.animate(
      [
        { opacity: 0, transform: "scale(0.5)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 320, delay: 140, easing: "cubic-bezier(0.34, 1.5, 0.64, 1)", fill: "backwards" },
    );
    board.querySelectorAll<HTMLElement>(".face").forEach((face) => {
      const v = Number(face.parentElement!.dataset.value) - 1;
      const wave = Math.floor(v / size) + (v % size);
      face.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(1.09)", offset: 0.4 },
          { transform: "scale(1)" },
        ],
        { duration: 420, delay: 380 + wave * 45, easing: "ease-in-out" },
      );
    });
  }

  $("#win-time").textContent = formatTime(time);
  $("#win-moves").textContent = String(moves);
  $("#win-time-best").hidden = !beat.time;
  $("#win-moves-best").hidden = !beat.moves;
  winTimer = window.setTimeout(showWin, motion ? 380 + (size * 2 - 2) * 45 + 500 : 200);
}

function showWin() {
  win.hidden = false;
  if (reducedMotion.matches) return;
  win.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
  sheet.animate(
    [
      { transform: "translateY(40px) scale(0.97)", opacity: 0 },
      { transform: "translateY(0) scale(1)", opacity: 1 },
    ],
    { duration: 420, easing: EASE_OUT },
  );
}

function hideWin() {
  win.hidden = true;
}

/* ───────────── input ───────────── */

area.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  e.preventDefault();

  // A tap directly on a tile moves that tile (and any between it and the gap).
  const tile = (e.target as Element).closest<HTMLElement>(".tile");
  if (tile && !solved) {
    const pos = puzzle.tiles.indexOf(Number(tile.dataset.value));
    if (!move(pos)) shake(tile);
    return;
  }

  // Elsewhere: the area is split into four triangles along its diagonals (an X).
  const r = area.getBoundingClientRect();
  const nx = (e.clientX - r.left) / r.width - 0.5;
  const ny = (e.clientY - r.top) / r.height - 0.5;
  const dir: Dir =
    Math.abs(ny) > Math.abs(nx) ? (ny < 0 ? "up" : "down") : nx < 0 ? "left" : "right";
  slide(dir);
});

const KEY_DIRS: Record<string, Dir> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  w: "up",
  s: "down",
  a: "left",
  d: "right",
};

document.addEventListener("keydown", (e) => {
  if (game.hidden || !win.hidden) return;
  const dir = KEY_DIRS[e.key];
  if (dir) {
    e.preventDefault();
    slide(dir);
  }
});

/* ───────────── screens ───────────── */

function show(screen: HTMLElement, from: HTMLElement) {
  from.hidden = true;
  screen.hidden = false;
  if (reducedMotion.matches) return;
  screen.animate(
    [
      { opacity: 0, transform: "scale(0.98)" },
      { opacity: 1, transform: "scale(1)" },
    ],
    { duration: 260, easing: EASE_OUT },
  );
}

function renderMenu() {
  const index = [4, 5, 6].indexOf(size);
  segButtons.forEach((b, i) => b.setAttribute("aria-checked", String(i === index)));
  menu.style.setProperty("--seg-index", String(index));
  const best = getBest(size);
  $("#best-time").textContent = best.time === undefined ? "—" : formatTime(best.time);
  $("#best-moves").textContent = best.moves === undefined ? "—" : String(best.moves);
}

segButtons.forEach((b) =>
  b.addEventListener("click", () => {
    size = Number(b.dataset.size);
    setSize(size);
    renderMenu();
  }),
);

$("#play").addEventListener("click", () => {
  newGame();
  show(game, menu);
});

function toMenu() {
  clearTimeout(winTimer);
  stopTimer();
  hideWin();
  renderMenu();
  show(menu, game);
}

$("#back").addEventListener("click", toMenu);
$("#to-menu").addEventListener("click", toMenu);
$("#restart").addEventListener("click", newGame);
$("#again").addEventListener("click", () => {
  hideWin();
  newGame();
});

renderMenu();
