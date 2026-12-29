// Small shared helpers and the pin icon for the preset navigation view models.

export const STAR =
  '<svg viewBox="0 0 16 16" class="star"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>';

/** Checks whether the value is a blank. */
export function isBlank(name: unknown): boolean {
  return /^new preset$/i.test(String(name || "").trim());
}

/** Implements the `number3` helper in the preset navigation view shared module. */
export function number3(n: number | undefined): string {
  return String(n).padStart(3, "0");
}
