import { describe, expect, it } from "vitest";

import { FirmwareOperationService } from "../../src/main/services/floor/FirmwareOperationService";
import { FirmwareOperationView } from "../../src/renderer/workbench/services/FirmwareOperationService";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import type { FirmwareWorkerResponse } from "../../src/domain/backend/firmware/workerProtocol";

describe("firmware operation coordinator", () => {
  it("broadcasts progress and uses the worker's confirmed outcome", async () => {
    const messages: ServerMessage[] = [];
    let resolve: ((value: FirmwareWorkerResponse) => void) | undefined;
    const transport = {
      send: () =>
        new Promise<FirmwareWorkerResponse>((done) => {
          resolve = done;
        }),
    };
    const service = new FirmwareOperationService(transport, (message) => messages.push(message));
    const result = service.capabilities();
    await new Promise((done) => setTimeout(done, 0));
    expect(service.operation(1)?.state).toBe("preparing");
    resolve?.({ id: 1, ok: true, result: "confirmed", value: { status: "unavailable", reason: "test" } });
    expect((await result).state).toBe("confirmed");
    expect((await result).value).toEqual({ status: "unavailable", reason: "test" });
    expect(
      messages.some((message) => message.type === "firmwareOperation" && message.operation.state === "confirmed"),
    ).toBe(true);
  });

  it("does not report confirmation from a request acknowledgement or a failed worker reply", async () => {
    const service = new FirmwareOperationService({
      send: async () => ({ id: 1, ok: false, error: { code: "NO", message: "No Floor." } }),
    });
    const result = await service.settings({ action: "read" });
    expect(result.state).toBe("failed");
    expect(result.detail).toBe("No Floor.");
  });
});

describe("renderer firmware operation view", () => {
  it("only changes after an operation server message and keeps the last one for each id", () => {
    const view = new FirmwareOperationView();
    const operation = {
      id: 1,
      kind: "capture" as const,
      target: {},
      state: "unknown" as const,
      progress: { done: 0, total: 1 },
    };
    expect(view.receive({ type: "firmwareOperation", operation })).toBe(true);
    expect(view.operationSnapshot()).toEqual([operation]);
    const confirmed = { ...operation, state: "confirmed" as const };
    view.receive({ type: "firmwareOperation", operation: confirmed });
    expect(view.operationSnapshot()).toEqual([confirmed]);
    expect(view.receive({ type: "notice", text: "hello" })).toBe(false);
  });
});
