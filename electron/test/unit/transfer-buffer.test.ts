import { describe, expect, it } from "vitest";

import {
  awaitSharedTransfer,
  completeSharedTransfer,
  createSharedTransfer,
  viewSharedTransfer,
} from "../../src/main/workers/transferBuffer";

describe("the worker transfer handshake", () => {
  it("hands data and an error back through the shared buffer", () => {
    const transfer = createSharedTransfer(2);
    completeSharedTransfer(transfer, { ok: true, data: new Uint8Array([4, 5]) });
    expect(awaitSharedTransfer(transfer, 1)).toEqual({
      ok: true,
      data: new Uint8Array([4, 5]),
      timedOut: false,
      error: "",
    });
    const failed = createSharedTransfer(2);
    completeSharedTransfer(failed, { ok: false, error: "the unit answered badly" });
    expect(awaitSharedTransfer(failed, 1)).toMatchObject({
      ok: false,
      error: "the unit answered badly",
    });
  });

  it("marks a timed-out read and exposes the same view of a buffer", () => {
    const transfer = createSharedTransfer(0);
    completeSharedTransfer(transfer, { ok: true, timedOut: true });
    expect(awaitSharedTransfer(transfer, 1)).toEqual({
      ok: true,
      data: new Uint8Array(0),
      timedOut: true,
      error: "",
    });
    const view = viewSharedTransfer(transfer.buffer);
    expect(view.payload.length).toBe(transfer.payload.length);
    expect(view.control[0]).toBe(transfer.control[0]);
  });
});
