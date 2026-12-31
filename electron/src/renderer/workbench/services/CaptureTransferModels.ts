// Renderer-facing transfer observations. Only a confirmed or unchanged result may present an address as the
// capture's current Floor location; in-progress and unknown results keep their destination explicitly provisional.

import type { CaptureAddress, TransferOutcome, TransferOutcomeState } from "../../../shared/types/floorCapture";
import { captureAddressLabel } from "../../../domain/backend/firmware/captureTransfer";

export { captureAddressLabel };

/** One narrow observation the library, drop panel and tray consume. */
export interface CaptureTransferView {
  requestId: string;
  state: TransferOutcomeState;
  label: string;
  detail: string;
  confirmedAddress?: CaptureAddress;
  proposedAddress?: CaptureAddress;
  terminal: boolean;
  retryable: boolean;
}

/** Maps any outcome into a truthful row, never turning progress or an unknown result into a location. */
export function captureTransferView(outcome: TransferOutcome): CaptureTransferView {
  const confirmed = outcome.state === "confirmed" || outcome.state === "unchanged";
  const label = transferStateLabel(outcome.state);
  const detail = outcome.reason ?? transferDetail(outcome, confirmed);
  return {
    requestId: outcome.requestId,
    state: outcome.state,
    label,
    detail,
    ...(confirmed && outcome.address ? { confirmedAddress: outcome.address } : {}),
    ...(!confirmed && outcome.address ? { proposedAddress: outcome.address } : {}),
    terminal: !["queued", "preparing", "writing", "verifying"].includes(outcome.state),
    retryable: outcome.state === "unknown" || outcome.state === "failed" || outcome.state === "cancelled",
  };
}

/** Returns the short status label for one transfer state. */
function transferStateLabel(state: TransferOutcomeState): string {
  if (state === "confirmed") return "Confirmed on the Floor";
  if (state === "unchanged") return "Already on the Floor";
  if (state === "refused") return "Refused";
  if (state === "unknown") return "Unresolved; read the Floor again";
  if (state === "cancelled") return "Cancelled";
  if (state === "failed") return "Failed";
  return state === "queued"
    ? "Queued"
    : state === "preparing"
      ? "Preparing"
      : state === "writing"
        ? "Writing"
        : "Checking the Floor";
}

/** Describes a terminal outcome without claiming an unconfirmed destination. */
function transferDetail(outcome: TransferOutcome, confirmed: boolean): string {
  if (confirmed && outcome.address)
    return `${captureAddressLabel(outcome.address)}${outcome.replaced ? ` replaced ${captureAddressLabel(outcome.replaced)}` : ""}.`;
  if (outcome.state === "unknown" && outcome.address)
    return `${captureAddressLabel(outcome.address)} may have changed; re-read before retrying.`;
  if (
    outcome.state === "queued" ||
    outcome.state === "preparing" ||
    outcome.state === "writing" ||
    outcome.state === "verifying"
  )
    return "The transfer is still in progress; no destination is confirmed yet.";
  return outcome.state === "unchanged"
    ? "The current Floor reading already matches this capture."
    : "No new Floor location was confirmed.";
}
