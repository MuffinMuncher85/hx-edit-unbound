import { describe, expect, it } from "vitest";

import {
  needsFreshReadBeforeRetry,
  newDeviceOperation,
  transitionDeviceOperation,
} from "../../src/domain/backend/firmware/deviceOperation";
import { FirmwareOperationQueue } from "../../src/main/workers/FirmwareOperationQueue";

describe("Floor operation state", () => {
  it("makes confirmation only after the verifying phase and keeps unknown retryable only by a read", () => {
    let operation = newDeviceOperation(1, "capture", { captureId: "amp" });
    operation = transitionDeviceOperation(operation, "preparing");
    operation = transitionDeviceOperation(operation, "writing");
    operation = transitionDeviceOperation(operation, "verifying");
    operation = transitionDeviceOperation(operation, "confirmed");
    expect(operation.state).toBe("confirmed");
    operation = newDeviceOperation(2, "capture", { captureId: "amp" });
    operation = transitionDeviceOperation(operation, "preparing");
    operation = transitionDeviceOperation(operation, "writing");
    operation = transitionDeviceOperation(operation, "unknown");
    expect(needsFreshReadBeforeRetry(operation)).toBe(true);
  });

  it("rejects jumping from queued to confirmed", () => {
    const operation = newDeviceOperation(1, "settings-change", { settingId: "choices" });
    expect(() => transitionDeviceOperation(operation, "confirmed")).toThrow(/Cannot move/);
  });
});

describe("serialized Floor operation queue", () => {
  it("never starts two operations together and ignores cancelled queued work", async () => {
    const queue = new FirmwareOperationQueue();
    const events: string[] = [];
    let release: (() => void) | undefined;
    const first = queue.run(1, "capability-read", {}, async ({ progress }) => {
      events.push("first-start");
      progress(0, 1, "Reading");
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      events.push("first-end");
      return { result: "confirmed" };
    });
    const second = queue.run(2, "settings-change", {}, async () => {
      events.push("second-start");
      return { result: "confirmed" };
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["first-start"]);
    expect(queue.cancel(2)).toBe(true);
    release?.();
    const firstResult = await first;
    const secondResult = await second;
    expect(firstResult.state).toBe("confirmed");
    expect(secondResult.state).toBe("cancelled");
    expect(events).toEqual(["first-start", "first-end"]);
  });

  it("keeps an unknown result unknown and lets a later read settle it", async () => {
    const queue = new FirmwareOperationQueue();
    const found = await queue.run(7, "capture", { captureId: "amp" }, async () => ({
      result: "unknown",
      detail: "Read again.",
    }));
    expect(found.state).toBe("unknown");
    expect(needsFreshReadBeforeRetry(found)).toBe(true);
  });
});
