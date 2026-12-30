import { describe, expect, it } from "vitest";

import { CaptureStoreService } from "../../src/renderer/workbench/services/CaptureStoreService";
import { FirmwareOperationView } from "../../src/renderer/workbench/services/FirmwareOperationService";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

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
    const pending = service.read(3);
    expect(pending?.state).toBe("queued");
    expect(service.operation(pending?.id ?? -1)).toBeUndefined();
    view.receive({
      type: "firmwareOperation",
      operation: { ...pending!, state: "confirmed", value: new Uint8Array([1]) },
    });
    expect(service.operation(pending?.id ?? -1)?.state).toBe("confirmed");
  });

  it("does not offer store-only storage where firmware has none and reports a Full-only split", () => {
    expect(serviceStorage("no-store", "original")).toBe("ir-slot");
    expect(serviceStorage("full-only-store", "full")).toBe("store");
    expect(serviceStorage("full-only-store", "original")).toBe("ir-slot");
  });
});

function serviceStorage(profile: "no-store" | "full-only-store", kind: "original" | "full"): string {
  const service = new CaptureStoreService({ ask: () => undefined });
  return service.storage(profileState(profile), kind).target;
}
