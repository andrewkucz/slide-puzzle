import type { Dir } from "./puzzle.ts";

export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
export const EASE_POP = "cubic-bezier(0.34, 1.4, 0.64, 1)";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const motionReduced = (): boolean => reduced.matches;

/** `element.animate`, skipped when the player prefers reduced motion. */
export function animate(
  el: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): void {
  if (!motionReduced()) el.animate(keyframes, options);
}

/** CSS translate of `px` in a direction. */
export function toward(dir: Dir, px: number): string {
  const x = dir === "left" ? -px : dir === "right" ? px : 0;
  const y = dir === "up" ? -px : dir === "down" ? px : 0;
  return `translate(${x}px, ${y}px)`;
}
