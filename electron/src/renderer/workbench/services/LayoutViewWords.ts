// The mode word: a copy variant for the live Floor and the offline demo.

import type { LayoutViewDeps } from "./LayoutViewTypes";

/** Implements the `modeWord` helper in the layout view words module. */
export function modeWord(deps: LayoutViewDeps, floor: string, demo: string): string {
  return deps.demo ? demo : floor;
}
