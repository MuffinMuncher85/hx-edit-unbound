// The bounded wait for a full edit-buffer write's completion notification.

import { K_NOTIFY_EVENT, K_NOTIFY_PAYLOAD, K_SEQ, NOTIFY_EVENT_COMPLETION } from "./constants";
import type { Channel } from "./channel";
import { isUsbMap, mapGet, type UsbValue } from "./types";

/** Checks whether a notification is the completion for one request sequence. */
function isCompletionFor(note: UsbValue, sequence: number): boolean {
  if (!isUsbMap(note) || mapGet(note, K_NOTIFY_EVENT) !== NOTIFY_EVENT_COMPLETION) return false;
  const payload = mapGet(note, K_NOTIFY_PAYLOAD);
  if (!isUsbMap(payload)) return true;
  const reported = mapGet(payload, K_SEQ);
  return typeof reported !== "number" || reported === sequence;
}

/** Waits for the matching completion, discarding earlier notifications and polling until its timeout. */
export function waitForCompletion(
  notify: Channel | null,
  poll: () => void,
  sequence: number,
  seconds: number,
  deferred: UsbValue[],
): boolean {
  if (notify === null) return false;
  const end = Date.now() / 1000 + seconds;
  while (true) {
    const notes = notify.takeAvailable();
    const at = notes.findIndex((note) => isCompletionFor(note, sequence));
    if (at >= 0) {
      deferred.push(...notes.slice(at + 1));
      return true;
    }
    if (Date.now() / 1000 >= end) return false;
    poll();
  }
}
