import { describe, expect, it } from "vitest";

import type { CaptureKind } from "../../src/shared/types/floorFirmware";
import { captureStorageAction, defaultCaptureKind } from "../../src/renderer/workbench/services/CaptureLibraryModels";
import { CaptureStoreService } from "../../src/renderer/workbench/services/CaptureStoreService";
import { FirmwareOperationView } from "../../src/renderer/workbench/services/FirmwareOperationService";
import { profileState, type FirmwareProfileName } from "../fixtures/floor-firmware/FloorSimulator";

const KINDS: readonly CaptureKind[] = ["original", "light16", "light14", "pedal", "full"];

describe("capture-store renderer view", () => {
  it("uses the shared storage answer and sends only a typed firmware ask", () => {
    const asks: { name: string; value: unknown }[] = [];
    const view = new FirmwareOperationView();
    const service = new CaptureStoreService({ ask: (name, value) => asks.push({ name, value }) }, view);
    const pending = service.list(profileState("all-kinds-store"));
    expect(pending?.state).toBe("queued");
    expect(asks[0]?.name).toBe("firmware");
    expect(asks[0]?.value).toMatchObject({ method: "capture-store", params: { action: "list" } });
    expect(service.list(profileState("no-store"))).toBeNull();
  });

  it("keeps an acknowledgement from becoming success until a server operation message arrives", () => {
    const view = new FirmwareOperationView();
    const service = new CaptureStoreService({ ask: () => undefined }, view);
    const requests = [
      service.list(profileState("all-kinds-store")),
      service.read(3),
      service.remove(3, "expected-identity"),
    ];
    for (const pending of requests) {
      expect(pending?.state).toBe("queued");
      expect(service.operation(pending?.id ?? -1)).toBeUndefined();
    }
    const first = requests[0]!;
    const second = requests[1]!;
    view.receive({
      type: "firmwareOperation",
      operation: { ...first, state: "confirmed", value: [] },
    });
    view.receive({
      type: "firmwareOperation",
      operation: { ...second, state: "confirmed", value: new Uint8Array([1]) },
    });
    expect(service.operation(first.id)?.state).toBe("confirmed");
    expect(service.operation(second.id)?.state).toBe("confirmed");
    expect(service.operation(requests[2]!.id)).toBeUndefined();
  });

  it("uses the shared placement result for every kind and current firmware shape", () => {
    for (const profile of ["no-store", "full-only-store", "all-kinds-store", "unsupported-store"] as const) {
      for (const kind of KINDS) {
        const state = profileState(profile);
        const service = new CaptureStoreService({ ask: () => undefined });
        expect(service.storage(state, kind)).toEqual(captureStorageAction(state, kind));
      }
    }
    expect(serviceStorage("no-store", "original")).toBe("ir-slot");
    expect(serviceStorage("all-kinds-store", "original")).toBe("store");
    expect(serviceStorage("all-kinds-store", "full")).toBe("store");
    expect(serviceStorage("full-only-store", "full")).toBe("store");
    expect(serviceStorage("full-only-store", "original")).toBe("ir-slot");
  });

  it("refuses store-only calls when the Floor is stale or has no store", () => {
    const asks: unknown[] = [];
    const service = new CaptureStoreService({ ask: (_name, value) => asks.push(value) });
    const current = profileState("all-kinds-store");
    if (current.status !== "current") throw new Error("The fixture must be a current capability state.");
    const historical = {
      status: "historical" as const,
      capabilities: current.capabilities,
      replacedAt: "2026-12-30T13:00:00.000Z",
    };
    expect(service.list(historical)).toBeNull();
    expect(service.read(1)).not.toBeNull();
    expect(asks).toHaveLength(1);
    expect(service.storeAllowed(historical, "original")).toBe(false);
    expect(service.storeAllowed(profileState("unsupported-store"), "light16")).toBe(false);
  });

  it("uses the selected default version to choose the capability-driven placement label", () => {
    expect(defaultCaptureKind("full")).toBe("full");
    expect(defaultCaptureKind("light14")).toBe("light14");
    expect(defaultCaptureKind("original")).toBe("original");
    expect(captureStorageAction(profileState("full-only-store"), defaultCaptureKind("full")).target).toBe("store");
    expect(captureStorageAction(profileState("full-only-store"), defaultCaptureKind("original")).target).toBe(
      "ir-slot",
    );
    expect(captureStorageAction(profileState("unsupported-store"), defaultCaptureKind("light16")).available).toBe(
      false,
    );
  });
});

function serviceStorage(profile: FirmwareProfileName, kind: CaptureKind): string {
  const service = new CaptureStoreService({ ask: () => undefined });
  return service.storage(profileState(profile), kind).target;
}
