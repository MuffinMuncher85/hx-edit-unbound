// Builds the .hlx port's host from the live session's own state and editor.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { LiveHost, LiveNativeHost } from "./liveTypes";

/** Implements the `liveNativeHost` helper in the live native wiring module. */
export function liveNativeHost(host: LiveHost): LiveNativeHost {
  return {
    catalog: host.catalog,
    symbols: host.models.table,
    defaults: host.models.defaults,
    blob: host.blob,
    presetName: String(host.state.preset.name || ""),
    /** Applies the blob. */
    applyBlob: (blob) => host.applyBlob(blob),
    editor: host.editor,
    clock: host.clock,
    /** Returns the adopt native result. */
    adoptNativeResult: (blob) => adoptNativeResult(host, blob),
    /** Restores the preset after native import. */
    restorePresetAfterNativeImport: () => restorePresetAfterNativeImport(host),
    /** Implements the `reportExportError` helper in the live native wiring module. */
    reportExportError: (message) => {
      host.nativeExportError = message;
    },
  };
}

/** Returns the adopt native result. */
function adoptNativeResult(host: LiveHost, blob: Uint8Array): ServerMessage[] {
  host.undoBlobs.length = 0;
  host.redoBlobs.length = 0;
  host.looking = null;
  host.adopt(blob);
  host.currentPreset.modified = true;
  return host.messages();
}

/** Restores the preset after native import. */
function restorePresetAfterNativeImport(host: LiveHost): void {
  if (host.currentPreset.modified) {
    host.currentPreset = host.editor.current();
    return;
  }
  host.currentPreset = host.editor.loadPreset(host.currentPreset.preset, host.currentPreset.setlist);
}
