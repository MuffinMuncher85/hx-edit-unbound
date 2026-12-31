// The page's live banner: unit status, preset names and the poll that adopts unit-side changes.

import type { LiveDeviceStatus, LiveHost } from "./liveTypes";
import type { CurrentPreset } from "../usb/editor";

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `bytesEqual` helper in the live device status module. */
function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  return left.every((byte, index) => byte === right[index]);
}

/** Implements the `deviceStatus` helper in the live device status module. */
export function deviceStatus(host: LiveHost, modelName: string): LiveDeviceStatus {
  try {
    const changed = host.notificationsActive ? false : pollUnit(host);
    return {
      live: true,
      model: modelName,
      name: host.currentPreset.name,
      preset: host.currentPreset.preset,
      setlist: host.currentPreset.setlist,
      modified: Boolean(host.currentPreset.modified),
      changed,
    };
  } catch (error) {
    return { live: false, error: errorText(error) };
  }
}

/** Implements the `pollUnit` helper in the live device status module. */
function pollUnit(host: LiveHost): boolean {
  const current = host.editor.current();
  const samePreset =
    current.setlist === host.currentPreset.setlist &&
    current.preset === host.currentPreset.preset &&
    current.name === host.currentPreset.name;
  if (!samePreset) return adoptExternal(host, current);
  const blob = host.editor.editBuffer();
  const metronomeDirty = host.metronomeDirty === true;
  if (
    !bytesEqual(blob, host.blob) ||
    (!metronomeDirty && Boolean(current.modified) !== Boolean(host.currentPreset.modified))
  ) {
    host.currentPreset = current;
    if (metronomeDirty) host.currentPreset.modified = true;
    host.adopt(blob);
    return true;
  }
  return false;
}

/** Implements the `adoptExternal` helper in the live device status module. */
function adoptExternal(host: LiveHost, current: CurrentPreset): boolean {
  host.undoBlobs.length = 0;
  host.redoBlobs.length = 0;
  host.currentPreset = current;
  host.metronomeDirty = false;
  host.looking = null;
  host.adopt(host.editor.editBuffer());
  return true;
}
