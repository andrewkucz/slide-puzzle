import "./style.css";
import { Puzzle, type Dir } from "./puzzle.ts";
import {
  getBest,
  getShuffleLock,
  getSize,
  recordResult,
  setShuffleLock,
  setSize,
} from "./scores.ts";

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

/* ───────────── shuffle cooldown ───────────── */

// Giving up on a board locks the next shuffle for a while, so nobody can spam
// for an easy layout. Solving the board lifts the lock.
const COOLDOWN = 10_000;
const restartBtn = $<HTMLButtonElement>("#restart");
const playBtn = $<HTMLButtonElement>("#play");
const confirmBox = $("#confirm");
let lockUntil = getShuffleLock();
let lockTimer = 0;

// Capped so a changed device clock can't lock the game for longer than one wait.
const lockLeft = () => Math.min(Math.max(lockUntil - Date.now(), 0), COOLDOWN);

function setLock(until: number) {
  lockUntil = until;
  setShuffleLock(until);
  renderLock();
}

function renderLock() {
  clearTimeout(lockTimer);
  const left = lockLeft();
  const seconds = Math.ceil(left / 1000);
  restartBtn.disabled = playBtn.disabled = left > 0;
  restartBtn.dataset.wait = left > 0 ? String(seconds) : "";
  restartBtn.setAttribute("aria-label", left > 0 ? `New shuffle in ${seconds}s` : "New shuffle");
  playBtn.textContent = left > 0 ? `Play in ${seconds}s` : "Play";
  if (left > 0) lockTimer = window.setTimeout(renderLock, left % 1000 || 1000);
}

/* ───────────── board ───────────── */

function newGame() {
  endDrag();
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
  setLock(Date.now() + COOLDOWN);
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
  });
  drawZones();
}

function move(pos: number): boolean {
  endDrag();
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

/* ───────────── win ───────────── */

function onSolved() {
  solved = true;
  setLock(0);
  stopTimer();
  const time = elapsedBefore;
  const beat = recordResult(size, time, moves);

  // The missing tile drops into place, then the whole board ripples.
  const last = makeTile(size * size);
  last.classList.add("final");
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

/* ───────────── tap zones ───────────── */

const GUTTER = 0.15; // full-height left / right strips, as a fraction of the width

/**
 * Where the up and down zones end, in px from the top of the game area: through
 * the middle of the top and bottom rows of tiles.
 */
function zoneLines(): { up: number; down: number } {
  const tile = tileEls[1];
  // offset* ignores transforms, so animations in flight don't skew the lines.
  const half = tile.offsetTop + tile.offsetHeight / 2; // offsetTop is the board gap
  return { up: board.offsetTop + half, down: board.offsetTop + board.offsetHeight - half };
}

type Corner = "tl" | "tr" | "bl" | "br";

/** Which board corner the empty slot is in, if it is in one. */
function blankCorner(): Corner | null {
  const r = puzzle.row(puzzle.blank);
  const c = puzzle.col(puzzle.blank);
  const last = size - 1;
  if ((r !== 0 && r !== last) || (c !== 0 && c !== last)) return null;
  return `${r === 0 ? "t" : "b"}${c === 0 ? "l" : "r"}`;
}

/**
 * With the gap in a corner only two directions can move, so the area is halved
 * by the diagonal through that corner. Each working side keeps its meaning and
 * takes over the dead side next to it, so every tap moves a tile.
 * `fx` and `fy` are fractions (0..1) of the game area.
 */
function cornerZone(corner: Corner, fx: number, fy: number): Dir {
  const top = corner[0] === "t";
  const left = corner[1] === "l";
  const above = fy < (top === left ? fx : 1 - fx);
  if (above === top) return top ? "up" : "down";
  return left ? "left" : "right";
}

/** The empty slot's square, in px from the game area's top-left corner. */
function holeRect(): { x: number; y: number; side: number } {
  const tile = tileEls[1];
  const gap = tile.offsetLeft;
  const pitch = tile.offsetWidth + gap;
  return {
    x: board.offsetLeft + gap + puzzle.col(puzzle.blank) * pitch,
    y: board.offsetTop + gap + puzzle.row(puzzle.blank) * pitch,
    side: tile.offsetWidth,
  };
}

/** Four triangles split by an X. */
function crossZone(fx: number, fy: number): Dir {
  if (Math.abs(fy - 0.5) > Math.abs(fx - 0.5)) return fy < 0.5 ? "up" : "down";
  return fx < 0.5 ? "left" : "right";
}

/** `x` and `y` are px from the game area's top-left corner. */
function zoneAt(x: number, y: number, width: number, height: number): Dir {
  const corner = blankCorner();

  // The empty slot has its own small X, where you press the side you want to pull
  // a tile in from (the opposite of the zones around it). In a corner, its two
  // dead triangles join the working ones.
  const hole = holeRect();
  const hx = (x - hole.x) / hole.side;
  const hy = (y - hole.y) / hole.side;
  if (hx >= 0 && hx <= 1 && hy >= 0 && hy <= 1) {
    // Mirroring the point through the slot's centre flips the direction.
    return corner ? cornerZone(corner, 1 - hx, 1 - hy) : crossZone(1 - hx, 1 - hy);
  }

  if (corner) return cornerZone(corner, x / width, y / height);
  if (x >= width * GUTTER && x <= width * (1 - GUTTER)) {
    const { up, down } = zoneLines();
    if (y < up) return "up";
    if (y > down) return "down";
  }
  return x < width / 2 ? "left" : "right";
}

/** Keeps the debug lines on the same numbers as the hit test. */
function drawZones() {
  if (!tileEls[1]) return;
  const { up, down } = zoneLines();
  area.dataset.corner = blankCorner() ?? "";
  const hole = holeRect();
  area.style.setProperty("--hole-x", `${hole.x}px`);
  area.style.setProperty("--hole-y", `${hole.y}px`);
  area.style.setProperty("--hole-side", `${hole.side}px`);
  area.style.setProperty("--gutter", `${GUTTER * 100}%`);
  area.style.setProperty("--up", `${up}px`);
  area.style.setProperty("--down", `${down}px`);
}

// Fires when the game screen is shown, and on rotation or window resizes.
new ResizeObserver(drawZones).observe(area);

/* ───────────── drag ───────────── */

const TAP_SLOP = 6; // px of travel before a press counts as a drag
const COMMIT = 0.4; // fraction of a slot that commits without a flick
const FLICK = 0.35; // px/ms

interface Drag {
  pointer: number;
  pos: number;
  /** The grabbed tile and any between it and the gap; they move together. */
  line: HTMLElement[];
  axis: "x" | "y";
  sign: 1 | -1; // direction of the gap along the axis
  start: number;
  pitch: number; // distance between neighbouring slots
  offset: number; // travel toward the gap, 0..pitch
  velocity: number; // px/ms, positive toward the gap
  time: number;
  moved: boolean;
}

let drag: Drag | null = null;

/** Starts tracking a press on a tile. False if that tile can't move. */
function startDrag(e: PointerEvent, tile: HTMLElement): boolean {
  const pos = puzzle.tiles.indexOf(Number(tile.dataset.value));
  const { blank } = puzzle;
  const sameRow = puzzle.row(pos) === puzzle.row(blank);
  if (!sameRow && puzzle.col(pos) !== puzzle.col(blank)) return false;

  const axis = sameRow ? "x" : "y";
  const sign = blank > pos ? 1 : -1;
  const step = sign * (sameRow ? 1 : size);
  const line: HTMLElement[] = [];
  for (let p = pos; p !== blank; p += step) line.push(tileEls[puzzle.tiles[p]]);

  drag = {
    pointer: e.pointerId,
    pos,
    line,
    axis,
    sign,
    start: axis === "x" ? e.clientX : e.clientY,
    pitch: tile.offsetWidth + tile.offsetLeft, // offsetLeft is the board gap
    offset: 0,
    velocity: 0,
    time: e.timeStamp,
    moved: false,
  };
  area.setPointerCapture(e.pointerId);
  return true;
}

/** Lets go of the tiles; CSS transitions carry them back to their slots. */
function endDrag() {
  if (!drag) return;
  for (const el of drag.line) {
    el.classList.remove("dragging");
    el.style.removeProperty("--dx");
    el.style.removeProperty("--dy");
  }
  drag = null;
}

area.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const travel = ((drag.axis === "x" ? e.clientX : e.clientY) - drag.start) * drag.sign;
  if (!drag.moved && Math.abs(travel) < TAP_SLOP) return;
  drag.moved = true;

  const offset = Math.min(Math.max(travel, 0), drag.pitch);
  const dt = e.timeStamp - drag.time;
  if (dt > 0) drag.velocity = (offset - drag.offset) / dt;
  drag.offset = offset;
  drag.time = e.timeStamp;

  for (const el of drag.line) {
    el.classList.add("dragging");
    el.style.setProperty(`--d${drag.axis}`, `${offset * drag.sign}px`);
  }
});

area.addEventListener("pointerup", (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const { pos, moved, offset, pitch, velocity, time } = drag;
  // A flick only counts if the finger was still moving when it lifted.
  const flick = e.timeStamp - time < 80 ? velocity : 0;
  const commit = !moved || flick > FLICK || (offset > pitch * COMMIT && flick > -FLICK);
  if (commit) move(pos);
  else endDrag();
});

area.addEventListener("pointercancel", (e) => {
  if (drag && e.pointerId === drag.pointer) endDrag();
});

/* ───────────── input ───────────── */

area.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  e.preventDefault();

  const r = area.getBoundingClientRect();
  const x = e.clientX - r.left;
  const y = e.clientY - r.top;

  // Pressing a tile that can move taps or drags it (and any tiles between it and
  // the gap). A stuck tile is just a tap on whichever zone it sits in. A tile
  // still sliding out of the empty slot doesn't block a press on the slot.
  const hole = holeRect();
  const inHole = x >= hole.x && x <= hole.x + hole.side && y >= hole.y && y <= hole.y + hole.side;
  const tile = (e.target as Element).closest<HTMLElement>(".tile");
  if (tile && !inHole && !solved && (drag || startDrag(e, tile))) return;

  slide(zoneAt(x, y, r.width, r.height));
});

// iOS Safari ignores `user-scalable=no` and can still double-tap zoom, so cancel
// the tap's default action too. Buttons are left alone because they need `click`.
document.addEventListener(
  "touchend",
  (e) => {
    if (!(e.target as Element).closest("button")) e.preventDefault();
  },
  { passive: false },
);

// The game area normally swallows gestures, and a page can't set its own zoom,
// so if it does end up zoomed, release pinching and say how to get back.
const hint = $(".hint");
const defaultHint = hint.textContent;
window.visualViewport?.addEventListener("resize", () => {
  const zoomed = window.visualViewport!.scale > 1.01;
  document.documentElement.classList.toggle("zoomed", zoomed);
  hint.textContent = zoomed ? "Pinch to zoom out" : defaultHint;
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
  if (e.key === "Escape") confirmBox.hidden = true;
  if (game.hidden || !win.hidden || !confirmBox.hidden) return;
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
  endDrag();
  clearTimeout(winTimer);
  stopTimer();
  hideWin();
  confirmBox.hidden = true;
  renderMenu();
  show(menu, game);
}

$("#back").addEventListener("click", toMenu);
$("#to-menu").addEventListener("click", toMenu);
// The timer keeps running behind the dialog, so it can't be used as a pause.
restartBtn.addEventListener("click", () => {
  endDrag();
  confirmBox.hidden = false;
});
$("#confirm-no").addEventListener("click", () => {
  confirmBox.hidden = true;
});
$("#confirm-yes").addEventListener("click", () => {
  confirmBox.hidden = true;
  newGame();
});
$("#again").addEventListener("click", () => {
  hideWin();
  newGame();
});

renderMenu();
renderLock();
