import { describe, expect, it } from "vitest";

import { FirmwareOperationService } from "../../src/main/services/floor/FirmwareOperationService";
import { CaptureStoreService } from "../../src/main/services/floor/CaptureStoreService";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

describe("capture-store coordinator", () => {
  it("routes a list through the operation service and keeps its confirmed value", async () => {
    const operations = new FirmwareOperationService({
      send: async (request) => ({
        id: request.id,
        ok: true,
        result: "confirmed",
        value: { connectionId: "c", entries: [] },
      }),
    });
    const result = await new CaptureStoreService(operations).list(profileState("all-kinds-store"));
    expect(result.kind).toBe("operation");
    if (result.kind !== "operation") return;
    expect(result.operation.state).toBe("confirmed");
    expect(result.operation.value).toEqual({ connectionId: "c", entries: [] });
  });

  it("refuses store actions on no-store firmware or a kind the store does not accept", async () => {
    let calls = 0;
    const operations = new FirmwareOperationService({
      send: async (request) => {
        calls += 1;
        return { id: request.id, ok: true, result: "confirmed" };
      },
    });
    const service = new CaptureStoreService(operations);
    expect((await service.list(profileState("no-store"))).kind).toBe("refused");
    expect((await service.capture(profileState("full-only-store"), { action: "upload", kind: "original" })).kind).toBe(
      "refused",
    );
    expect(calls).toBe(0);
  });
});
