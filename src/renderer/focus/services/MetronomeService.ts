// Focus Mode's metronome context adapter: reads the same epoch/revision context the Workbench metronome service uses
// and keeps the shared model so replies from a previous preset load cannot reach the Focus tile.

import type { PresetState } from "../../../shared/types/preset";
import type { FocusPresetState } from "../models";
import { metronomeContextOf, type MetronomeContext } from "../../workbench/services/MetronomeService";

/** Derives Focus Mode's context from its mirrored preset state. */
export function focusMetronomeContext(state: FocusPresetState | null): MetronomeContext | null {
  return metronomeContextOf(state as unknown as PresetState | null);
}
