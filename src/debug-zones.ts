import { GUTTER, openBands, type ZoneLayout } from "./zones.ts";

const line = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}L${x2} ${y2}`;

/** Draws the tap zones over the game area. Returns a function that redraws them. */
export function createZoneOverlay(area: HTMLElement): (layout: ZoneLayout) => void {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("zones");
  svg.setAttribute("aria-hidden", "true");
  area.append(svg);

  return (layout) => {
    const { width: w, height: h, up, down, hole, corner } = layout;
    const open = openBands(layout);
    const { x, y, side } = hole;
    const falls = corner === "tl" || corner === "br"; // diagonal runs like "\"
    const left = w * GUTTER;
    const right = w - left;

    const lines = corner
      ? [falls ? line(0, 0, w, h) : line(w, 0, 0, h)]
      : [
          line(left, 0, left, h),
          line(right, 0, right, h),
          open.up ? line(left, up, right, up) : "",
          open.down ? line(left, down, right, down) : "",
          line(w / 2, open.up ? up : 0, w / 2, open.down ? down : h),
        ];
    if (!corner || falls) lines.push(line(x, y, x + side, y + side));
    if (!corner || !falls) lines.push(line(x + side, y, x, y + side));

    const labels = [
      { text: "up", x: w / 2, y: h * 0.1, on: open.up },
      { text: "down", x: w / 2, y: h * 0.92, on: open.down },
      { text: "left", x: left / 2, y: h * 0.2, on: corner?.[1] !== "r" },
      { text: "right", x: w - left / 2, y: h * 0.2, on: corner?.[1] !== "l" },
    ];
    svg.innerHTML =
      `<path d="${lines.join("")}" />` +
      labels
        .filter((l) => l.on)
        .map((l) => `<text x="${l.x}" y="${l.y}">${l.text}</text>`)
        .join("");
  };
}
