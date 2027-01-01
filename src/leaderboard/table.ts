import { type Entry, PLACES } from "../../server/types.ts";
import { formatTime } from "../clock.ts";

const REGIONAL_A = 0x1f1e6;
const regions = new Intl.DisplayNames("en", { type: "region" });

/** "CA" → 🇨🇦. Windows has no flag emoji and shows the two letters instead. */
function flag(country: string): string {
  return String.fromCodePoint(...[0, 1].map((i) => REGIONAL_A + country.charCodeAt(i) - 65));
}

/**
 * Every place is always drawn, so nothing moves when the times arrive. `mine` is
 * highlighted, and added at the bottom with its rank if it's below those shown.
 */
export function renderTable(
  el: HTMLElement,
  entries: Entry[],
  mine?: { place: number; entry: Entry },
): void {
  const drawRow = (place: number, entry?: Entry) => {
    const row = document.createElement("li");
    row.classList.toggle("mine", place === mine?.place);
    row.classList.toggle("below", place > PLACES);
    row.classList.toggle("empty", !entry);

    const cell = (className: string, text: string) => {
      const span = document.createElement("span");
      span.className = className;
      span.textContent = text;
      row.append(span);
      return span;
    };
    cell("place", String(place));
    const origin = cell("flag", entry ? (entry.country ? flag(entry.country) : "🌐") : "");
    if (entry) {
      origin.role = "img";
      origin.ariaLabel = origin.title = entry.country
        ? (regions.of(entry.country) ?? entry.country)
        : "Unknown country";
    }
    cell("name", entry?.name ?? "---");
    cell("value", entry ? formatTime(entry.time) : "-:--.-");
    return row;
  };
  const rows = Array.from({ length: PLACES }, (_, i) => drawRow(i + 1, entries[i]));
  if (mine && mine.place > PLACES) rows.push(drawRow(mine.place, mine.entry));
  el.replaceChildren(...rows);
}
