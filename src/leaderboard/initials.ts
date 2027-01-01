import { CHARACTERS } from "../../server/names.ts";

const HOLD = 350; // ms before a held button repeats
const REPEAT = 80; // ms between repeats

/** Three letters or digits picked with arrows, like an arcade cabinet. Typing works too. */
export class Initials {
  private readonly slots: HTMLElement[];

  constructor(el: HTMLElement) {
    this.slots = ["First", "Second", "Third"].map((label) => {
      const slot = document.createElement("div");
      slot.className = "letter";
      slot.role = "spinbutton";
      slot.tabIndex = 0;
      slot.ariaLabel = `${label} character`;
      slot.addEventListener("keydown", (e) => this.key(e, slot));

      const column = document.createElement("div");
      column.append(this.arrow(slot, -1), slot, this.arrow(slot, 1));
      el.append(column);
      return slot;
    });
    this.value = "AAA";
  }

  get value(): string {
    return this.slots.map((slot) => slot.textContent).join("");
  }

  set value(name: string) {
    this.slots.forEach((slot, i) => this.set(slot, name[i]));
  }

  private set(slot: HTMLElement, letter: string): void {
    slot.textContent = letter;
    slot.ariaValueText = letter;
    slot.ariaValueNow = String(CHARACTERS.indexOf(letter) + 1);
  }

  private turn(slot: HTMLElement, by: number): void {
    const index = CHARACTERS.indexOf(slot.textContent);
    this.set(slot, CHARACTERS[(index + by + CHARACTERS.length) % CHARACTERS.length]);
  }

  private key(e: KeyboardEvent, slot: HTMLElement): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const index = this.slots.indexOf(slot);
    if (/^[a-z0-9]$/i.test(e.key)) {
      this.set(slot, e.key.toUpperCase());
      this.slots[index + 1]?.focus();
    } else if (e.key === "ArrowUp") this.turn(slot, -1);
    else if (e.key === "ArrowDown") this.turn(slot, 1);
    else if (e.key === "ArrowLeft" || e.key === "Backspace") this.slots[index - 1]?.focus();
    else if (e.key === "ArrowRight") this.slots[index + 1]?.focus();
    else return;
    e.preventDefault();
  }

  /** Steps once when pressed, then keeps going while held. */
  private arrow(slot: HTMLElement, by: 1 | -1): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "letter-btn";
    button.tabIndex = -1; // the letter itself takes arrow keys
    button.ariaHidden = "true";
    button.innerHTML = `<svg viewBox="0 0 24 24"><path d="${by < 0 ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}" /></svg>`;

    let timer = 0;
    const repeat = (wait: number) => {
      this.turn(slot, by);
      timer = window.setTimeout(repeat, wait, REPEAT);
    };
    button.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      clearTimeout(timer);
      repeat(HOLD);
    });
    for (const end of ["pointerup", "pointercancel", "pointerleave"]) {
      button.addEventListener(end, () => clearTimeout(timer));
    }
    return button;
  }
}
