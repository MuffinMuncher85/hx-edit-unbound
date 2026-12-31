// Workbench server slice: owns the immutable host snapshot plus the optimistic local pick actions.

import type { SelectionRef } from "../../../domain/workbench/chain/selection";
import type { ServerSnapshot } from "../services/ServerSnapshotStore";
import { emptySnapshot, reduceServerSnapshot } from "../services/ServerSnapshotStore";
import type { OptimisticSnapshotRestore, WorkbenchSliceCreator } from "./types";

export interface ServerSlice {
  server: Readonly<ServerSnapshot>;
  applyServerMessage(message: unknown): ServerSnapshot;
  applyOptimisticPick(selected: SelectionRef): void;
  restoreOptimisticPick(shown: OptimisticSnapshotRestore): void;
}

/** Creates the server slice; `visible` seeds the snapshot visibility. */
export function createServerSlice(visible: boolean): WorkbenchSliceCreator<ServerSlice> {
  return (set, get) => ({
    server: emptySnapshot(visible),
    /** Applies one host message through the pure reducer and notifies only on change. */
    applyServerMessage: (message) => {
      const current = get().server;
      const next = reduceServerSnapshot(current, message);
      if (next !== current) set({ server: next });
      return next;
    },
    /** Selects a block locally at once; the host's reading follows on the next state message. */
    applyOptimisticPick: (selected) => {
      const state = get().server.state;
      if (!state) return;
      set({
        server: {
          ...get().server,
          state: { ...state, selected: { dsp: selected.dsp, id: selected.id }, values: {}, assign: null },
        },
      });
    },
    /** Restores the shown selection, values and assign after an optimistic pick times out. */
    restoreOptimisticPick: (shown) => {
      const state = get().server.state;
      if (!state) return;
      set({
        server: {
          ...get().server,
          state: { ...state, selected: shown.selected, values: shown.values, assign: shown.assign },
        },
      });
    },
  });
}
