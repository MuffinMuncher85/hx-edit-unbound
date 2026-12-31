import { describe, expect, it } from "vitest";

import { captureAddressLabel, captureTransferView } from "../../src/renderer/workbench/services/CaptureTransferModels";
import type { TransferOutcome } from "../../src/shared/types/floorCapture";

const capture = {
  captureId: "amp-a",
  version: "original" as const,
  contentIdentity: "a".repeat(64),
};
const address = { storage: "store" as const, number: 6 };

function outcome(state: TransferOutcome["state"], reason?: string): TransferOutcome {
  return {
    operationId: 1,
    requestId: "req",
    capture,
    state,
    address,
    ...(reason ? { reason } : {}),
  };
}

describe("capture transfer observations", () => {
  it("never shows a queued, preparing, writing or verifying target as confirmed", () => {
    for (const state of ["queued", "preparing", "writing", "verifying"] as const) {
      const view = captureTransferView(outcome(state));
      expect(view.terminal).toBe(false);
      expect(view.confirmedAddress).toBeUndefined();
      expect(view.proposedAddress).toEqual(address);
      expect(view.detail).not.toContain("now in Store number");
    }
  });

  it("labels only confirmed and unchanged locations as current", () => {
    expect(captureTransferView(outcome("confirmed"))).toMatchObject({
      terminal: true,
      confirmedAddress: address,
      label: "Confirmed on the Floor",
    });
    expect(captureTransferView(outcome("unchanged"))).toMatchObject({
      terminal: true,
      confirmedAddress: address,
      label: "Already on the Floor",
    });
    expect(captureAddressLabel({ storage: "ir-slot", number: 4 })).toBe("User IR slot 4");
  });

  it("keeps unknown, refused, cancelled and failed outcomes distinct and actionable", () => {
    const unknown = captureTransferView(outcome("unknown", "the reply was lost"));
    expect(unknown).toMatchObject({ state: "unknown", retryable: true, label: "Unresolved; read the Floor again" });
    expect(unknown.confirmedAddress).toBeUndefined();
    expect(captureTransferView(outcome("refused", "changed occupant"))).toMatchObject({
      state: "refused",
      detail: "changed occupant",
      terminal: true,
    });
    expect(captureTransferView(outcome("cancelled")).retryable).toBe(true);
    expect(captureTransferView(outcome("failed", "disk error")).detail).toBe("disk error");
  });
});
