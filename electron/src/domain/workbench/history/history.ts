// Pure undo/redo availability rules based on HX Edit's undo position.

export interface OwnStepsTrack {
  preset?: string;
  at?: number | null;
  steps?: number | null;
}

export interface OwnSteps {
  preset: string;
  at: number | null;
  steps: number | null;
}

/** Implements the `workbenchOwnSteps` helper in the history module. */
export function workbenchOwnSteps(
  track: OwnStepsTrack | null | undefined,
  at: unknown,
  preset: string | undefined,
  size: unknown,
): OwnSteps {
  if (!Number.isInteger(at)) return { preset: preset || track?.preset || "", at: null, steps: null };
  if (!preset && track) preset = track.preset;
  if (!track || track.preset !== preset || !Number.isInteger(track.at) || !Number.isInteger(track.steps)) {
    return { preset: preset ?? "", at: at as number, steps: 0 };
  }
  const ring = Number.isInteger(size) && (size as number) >= 2 ? (size as number) : null;
  let move = (at as number) - (track.at as number);
  if (ring) {
    move = ((move % ring) + ring) % ring;
    if (move > ring / 2) move -= ring;
  }
  return { preset: preset ?? "", at: at as number, steps: Math.max(0, (track.steps as number) + move) };
}

/** Implements the `workbenchUndoRedo` helper in the history module. */
export function workbenchUndoRedo(
  undo: unknown,
  redo: unknown,
  own: { steps?: number | null } | null | undefined,
  redoTrack: { redo?: boolean } | null | undefined,
): { undo: boolean; redo: boolean } {
  return {
    undo: typeof undo === "boolean" ? undo : !(own && own.steps === 0),
    redo: typeof redo === "boolean" ? redo : !!(redoTrack && redoTrack.redo),
  };
}

export interface RedoTrack {
  preset?: string;
  at?: number | null;
  top?: number | null;
  redo?: boolean;
}

/** Implements the `workbenchRedo` helper in the history module. */
export function workbenchRedo(
  track: RedoTrack | null | undefined,
  at: unknown,
  preset: string,
  redoing: boolean,
): { preset: string; at: number | null; top: number | null; redo: boolean } {
  if (!Number.isInteger(at)) return { preset, at: null, top: null, redo: true };
  if (!preset && track) preset = track.preset ?? "";
  if (!track || track.preset !== preset || !Number.isInteger(track.at) || !Number.isInteger(track.top)) {
    return { preset, at: at as number, top: at as number, redo: false };
  }
  const top = Math.max(
    (at as number) > (track.at as number) && !redoing ? (at as number) : (track.top as number),
    at as number,
  );
  return { preset, at: at as number, top, redo: (at as number) < top };
}
