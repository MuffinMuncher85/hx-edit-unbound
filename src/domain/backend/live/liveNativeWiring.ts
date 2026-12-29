// Builds the .hlx port's host from the live session's own state and editor.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { LiveHost, LiveNativeHost } from "./liveTypes";

export function liveNativeHost(host: LiveHost): LiveNativeHost {
  return {
    catalog: host.catalog,
    symbols: host.models.table,
    defaults: host.models.defaults,
    blob: host.blob,
    presetName: String(host.state.preset.name || ""),
    applyBlob: (blob) => host.applyBlob(blob),
    editor: host.editor,
    clock: host.clock,
    adoptNativeResult: (blob) => adoptNativeResult(host, blob),
    restorePresetAfterNativeImport: () => restorePresetAfterNativeImport(host),
    reportExportError: (message) => {
      host.nativeExportError = message;
    },
  };
}

function adoptNativeResult(host: LiveHost, blob: Uint8Array): ServerMessage[] {
  host.undoBlobs.length = 0;
  host.redoBlobs.length = 0;
  host.looking = null;
  host.adopt(blob);
  host.currentPreset.modified = true;
  return host.messages();
}

function restorePresetAfterNativeImport(host: LiveHost): void {
  if (host.currentPreset.modified) {
    host.currentPreset = host.editor.current();
    return;
  }
  host.currentPreset = host.editor.loadPreset(host.currentPreset.preset, host.currentPreset.setlist);
}
