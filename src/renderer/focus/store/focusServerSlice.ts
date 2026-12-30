// Focus Mode server slice: the immutable mirror of the host's Focus-relevant messages.

import type { StateCreator } from "zustand";
import { traceAppliedState } from "../../../domain/backend/live/liveSyncTrace";
import type { FocusCatalog, FocusDspItem, FocusLookState, FocusPresetState } from "../models";
import type { FocusStore } from "./focusStore";

export interface FocusServerSlice {
  catalog: FocusCatalog | null;
  state: FocusPresetState | null;
  dsp: FocusDspItem[] | null;
  look: FocusLookState | null;
  floor: Record<string, unknown> | null;
  visible: boolean;
  applyFocusMessage(message: unknown): void;
}

interface FocusMessage {
  type?: string;
  catalog?: FocusCatalog;
  state?: FocusPresetState;
  dsp?: FocusDspItem[] | null;
  look?: FocusLookState | null;
  floor?: Record<string, unknown> | null;
  text?: unknown;
  shown?: boolean;
}

type FocusServerCreator = StateCreator<FocusStore, [], [], FocusServerSlice>;
type FocusServerSet = Parameters<FocusServerCreator>[0];

/** Creates the Focus server slice; `visible` seeds the visibility flag. */
export function createFocusServerSlice(visible: boolean): FocusServerCreator {
  return (set) => ({
    catalog: null,
    state: null,
    dsp: null,
    look: null,
    floor: null,
    visible,
    /** Applies one host message immutably; malformed or unknown messages are no-ops. */
    applyFocusMessage: (message) => applyFocusMessage(set, message),
  });
}

/** Applies one recognized Focus message; malformed or unknown messages are no-ops. */
function applyFocusMessage(set: FocusServerSet, message: unknown): void {
  if (!message || typeof message !== "object") return;
  const input = message as FocusMessage;
  switch (input.type) {
    case "catalog":
      set({ catalog: input.catalog || null });
      return;
    case "state":
      set((slice) => {
        if (isOlderFocusState(input.state, slice.state)) return {};
        traceAppliedState(input.state);
        return { state: input.state || null };
      });
      return;
    case "dsp":
      set({ dsp: input.dsp || null });
      return;
    case "look":
      set({ look: input.look || null });
      return;
    case "floor":
      set({ floor: input.floor || null });
      return;
    case "notice":
      set((state) => ({ toast: String(input.text || ""), toastId: state.toastId + 1 }));
      return;
    case "shown":
      setFocusShown(set, input);
      return;
    default:
      return;
  }
}

/** Applies a `shown` message: hiding clears pickers, the look panel and the toast. */
function setFocusShown(set: FocusServerSet, input: FocusMessage): void {
  if (input.shown === true) {
    set({ visible: true });
    return;
  }
  set((state) => ({ visible: false, picking: null, lookOpen: false, toast: "", toastId: state.toastId + 1 }));
}

/** Checks whether an incoming Focus state is older than the shown state in the same live-session epoch. */
function isOlderFocusState(incoming: FocusPresetState | undefined, previous: FocusPresetState | null): boolean {
  if (!incoming || !previous || typeof incoming.epoch !== "string" || typeof incoming.revision !== "number") {
    return false;
  }
  if (previous.epoch !== incoming.epoch || typeof previous.revision !== "number") return false;
  return incoming.revision < previous.revision;
}
