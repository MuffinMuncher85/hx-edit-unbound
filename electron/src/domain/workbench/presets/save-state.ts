// Pure unsaved/saved and preview/save sequencing rules for the loaded preset.

export interface SavedMark {
  key: string;
  at: number | null;
  settle?: number;
}

export interface PreviewEnded {
  from?: number;
  to?: number;
  at?: number;
}

export interface SaveHold {
  since: number;
  until: number;
  offAt: number;
}

/** Implements the `workbenchUnsaved` helper in the save state module. */
export function workbenchUnsaved(undoAt: unknown, preset: string, mark: SavedMark | null | undefined): boolean {
  if (!preset || typeof undoAt !== "number" || !mark || mark.key !== preset || typeof mark.at !== "number")
    return false;
  return undoAt !== mark.at;
}

export const WORKBENCH_LOAD_SETTLE_MS = 2500;

/** Implements the `workbenchSettledMark` helper in the save state module. */
export function workbenchSettledMark(
  mark: SavedMark | null,
  key: string,
  undoAt: unknown,
  now: number,
  editAskedAt: number | null,
): SavedMark | null {
  if (
    !mark ||
    mark.key !== key ||
    !mark.settle ||
    now > mark.settle ||
    typeof undoAt !== "number" ||
    undoAt === mark.at
  )
    return mark;
  if (editAskedAt && editAskedAt >= mark.settle - WORKBENCH_LOAD_SETTLE_MS) return mark;
  return { ...mark, at: undoAt };
}

export const WORKBENCH_PREVIEW_END_MS = 8000;

/** Implements the `workbenchPreviewMark` helper in the save state module. */
export function workbenchPreviewMark(
  mark: SavedMark | null,
  key: string,
  undoAt: unknown,
  ended: PreviewEnded | null | undefined,
  now: number,
): SavedMark | null {
  if (
    !mark ||
    mark.key !== key ||
    !ended ||
    typeof ended.from !== "number" ||
    typeof ended.to !== "number" ||
    typeof ended.at !== "number" ||
    now > ended.at + WORKBENCH_PREVIEW_END_MS
  )
    return mark;
  if (mark.at !== ended.from || undoAt !== ended.to) return mark;
  return { ...mark, at: undoAt as number };
}

/** Implements the `workbenchPreviewOn` helper in the save state module. */
export function workbenchPreviewOn(
  state: { previewing?: boolean } | null | undefined,
  floor: { trial?: unknown } | null | undefined,
  tray: { trial?: unknown; tray?: unknown[] } | null | undefined,
): "library" | "tray" | "session" | "" {
  /** Implements the `set` operation. */
  const set = (value: unknown): boolean => value !== null && value !== undefined;
  if (floor && set(floor.trial)) return "library";
  if (
    tray &&
    set(tray.trial) &&
    Array.isArray(tray.tray) &&
    tray.tray.some(
      (item) =>
        item &&
        (item as { state?: unknown; trial?: unknown }).state === "ready" &&
        (item as { trial?: unknown }).trial === tray.trial,
    )
  )
    return "tray";
  if (state && state.previewing === true) return "session";
  return "";
}

export const WORKBENCH_PREVIEW_END_WAIT_MS = 10000;
export const WORKBENCH_PREVIEW_STEP_MS = 1500;

/** Implements the `workbenchSaveHold` helper in the save state module. */
export function workbenchSaveHold(
  held: SaveHold,
  now: number,
  on: string,
  undoAt: unknown,
  ended: PreviewEnded | null | undefined,
): { next: "wait" | "save" | "give-up"; offAt: number } {
  if (on) return { next: now > held.until ? "give-up" : "wait", offAt: 0 };
  const offAt = held.offAt || now;
  const fresh = !!ended && typeof ended.at === "number" && ended.at >= held.since && typeof ended.to === "number";
  if (!fresh || undoAt === ended.to || now - offAt >= WORKBENCH_PREVIEW_STEP_MS) return { next: "save", offAt };
  return { next: "wait", offAt };
}
