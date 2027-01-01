import { type Entry, PLACES } from "../../server/types.ts";
import { formatTime } from "../clock.ts";

const REGIONAL_A = 0x1f1e6;
const regions = new Intl.DisplayNames("en", { type: "region" });

/** "CA" → 🇨🇦. Windows has no flag emoji and shows the two letters instead. */
function flag(country: string): string {
  return String.fromCodePoint(...[0, 1].map((i) => REGIONAL_A + country.charCodeAt(i) - 65));
}

/** Every place is always drawn, so nothing moves when the times arrive. */
export function renderTable(el: HTMLElement, entries: Entry[], mine?: number): void {
  const rows = Array.from({ length: PLACES }, (_, i) => {
    const entry: Entry | undefined = entries[i];
    const row = document.createElement("li");
    row.classList.toggle("mine", i + 1 === mine);
    row.classList.toggle("empty", !entry);

    const cell = (className: string, text: string) => {
      const span = document.createElement("span");
      span.className = className;
      span.textContent = text;
      row.append(span);
      return span;
    };
    cell("place", String(i + 1));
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
  });
  el.replaceChildren(...rows);
}
