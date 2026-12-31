// Player-facing labels for a capture destination. This stays pure so Main and the renderer use the same words.

import type { CaptureAddress } from "../../../shared/types/floorCapture";

/** Names an address with the storage words a player sees. */
export function captureAddressLabel(address: CaptureAddress): string {
  return address.storage === "store" ? `Store number ${address.number}` : `User IR slot ${address.number}`;
}
