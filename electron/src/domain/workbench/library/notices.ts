// Pure status and notice text: each view's status line, library empty state and the firmware notice.

export interface StatusTrack {
  text: string;
  page: string;
}

/** Implements the `workbenchStatusOwner` helper in the notices module. */
export function workbenchStatusOwner(track: StatusTrack | null | undefined, text: unknown, page: string): StatusTrack {
  const value = typeof text === "string" ? text : "";
  return track && track.text === value ? track : { text: value, page };
}

/** Implements the `workbenchStatusFor` helper in the notices module. */
export const workbenchStatusFor = (track: StatusTrack | null | undefined, page: string): string =>
  track && track.page === page ? track.text : "";

/** Implements the `workbenchLibraryWords` helper in the notices module. */
export function workbenchLibraryWords(
  lib: unknown,
  total: number,
  shown: number,
  words: { empty: string; none: string },
): { trouble: string; empty: string } {
  const problem =
    lib &&
    typeof lib === "object" &&
    (lib as { problem?: unknown }).problem &&
    typeof (lib as { problem?: unknown }).problem === "object"
      ? (lib as { problem: Record<string, unknown> }).problem
      : null;
  const trouble = problem && typeof problem.text === "string" ? problem.text : "";
  return { trouble, empty: shown ? "" : total ? words.none : trouble ? "" : words.empty };
}

/** Implements the `workbenchFirmwareNote` helper in the notices module. */
export function workbenchFirmwareNote(options: unknown, dismissed: unknown): string {
  const text =
    options &&
    typeof options === "object" &&
    typeof (options as { firmwareNotice?: unknown }).firmwareNotice === "string"
      ? (options as { firmwareNotice: string }).firmwareNotice
      : "";
  return text && text !== dismissed ? text : "";
}
