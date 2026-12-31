import { describe, expect, it } from "vitest";

import { PermanentCaptureService } from "../../src/main/services/floor/PermanentCaptureService";
import { captureStoreIdentity, storePlaceOf } from "../../src/domain/backend/firmware/captureStoreProtocol";
import { wavFromSamples } from "../../src/domain/backend/ir";
import { inspectPayload } from "../../src/domain/backend/live/floorInventory";
import type { DeviceOperation, DeviceOperationTarget } from "../../src/shared/types/firmwareOperation";
import type { CaptureKind, FirmwareCapabilityState } from "../../src/shared/types/floorFirmware";
import type { CaptureStoreInfo, PermanentCaptureRequest, StoreEntry } from "../../src/shared/types/floorCapture";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

const data = wavFromSamples([0.1, 0.2, 0.3]);
const contentIdentity = inspectPayload(data).contentId;
const storeIdentity = captureStoreIdentity(data).identity;

function currentState(versionRegion = false): FirmwareCapabilityState & { status: "current" } {
  const state = profileState("all-kinds-store");
  if (state.status !== "current") throw new Error("the profile must be current");
  return {
    status: "current",
    capabilities: {
      ...state.capabilities,
      connectionId: "sim-connection",
      captureStore: {
        ...state.capabilities.captureStore,
        ...(versionRegion ? { versionRegion: true } : {}),
      },
    },
  };
}

function operation(state: DeviceOperation["state"], value?: unknown, detail?: string, id = 7): DeviceOperation {
  return {
    id,
    kind: "capture",
    target: {},
    state,
    progress: { done: state === "confirmed" ? 1 : 0, total: 1 },
    ...(value === undefined ? {} : { value }),
    ...(detail ? { detail } : {}),
  };
}

interface Options {
  region?: boolean;
  noStore?: boolean;
  missingLayout?: boolean;
  unknownNext?: boolean;
}

function harness(options: Options = {}) {
  const state = options.noStore ? profileState("no-store") : currentState(options.region);
  const capabilities = state.status === "current" ? { ...state.capabilities, connectionId: "sim-connection" } : null;
  const entries: StoreEntry[] = [];
  const calls: PermanentCaptureRequest[] = [];
  let payloadData = data;
  let unknownNext = options.unknownNext === true;
  const info: CaptureStoreInfo = {
    format: 2,
    slots: 128,
    fileMax: 128,
    putMax: 960,
    mounted: true,
    blank: false,
    free: 128,
    armed: false,
    ...(options.missingLayout ? {} : { layout: "8c35131c", versionMap: "8c35131c" }),
    ...(options.region ? { versionRegion: { format: 1, mounted: true, blank: false, free: 639 } } : {}),
  };
  const operations = {
    async capabilities(): Promise<DeviceOperation> {
      return operation(
        "confirmed",
        capabilities ? { status: "current", capabilities } : { status: "unavailable", reason: "none" },
      );
    },
    async capture(params: { action: string }): Promise<DeviceOperation> {
      if (params.action === "info") return operation("confirmed", info);
      return operation("confirmed", {
        connectionId: "sim-connection",
        entries: structuredClone(entries),
        complete: true,
        ...(options.region ? { versionRegion: true } : {}),
      });
    },
    async permanent(params: {
      request: PermanentCaptureRequest;
      address: { storage: "store" | "ir-slot"; number: number };
      data?: Uint8Array;
    }): Promise<DeviceOperation> {
      calls.push(params.request);
      if (params.address.storage === "store" && !options.noStore) {
        const { request, address, data: bytes } = params;
        if (request.mode === "remove") {
          for (let index = entries.length - 1; index >= 0; index -= 1) {
            const entry = entries[index]!;
            if (entry.number === address.number && (entry.version ?? entry.kind) === request.capture.version)
              entries.splice(index, 1);
          }
        } else if (bytes) {
          if (options.region && request.capture.version !== "full") {
            for (let index = entries.length - 1; index >= 0; index -= 1) {
              const entry = entries[index]!;
              if (entry.number === address.number && entry.version === request.capture.version)
                entries.splice(index, 1);
            }
          }
          entries.push({
            number: address.number,
            kind: request.capture.version,
            version: request.capture.version,
            name: "Amp",
            identity: storeIdentity,
            ampId: request.capture.ampId,
            ...(options.region ? { place: storePlaceOf(request.capture.version) } : {}),
          });
        }
      }
      if (unknownNext) {
        unknownNext = false;
        return operation("unknown", undefined, "the link was lost after the write");
      }
      return operation("confirmed", { address: params.address });
    },
  };
  const service = new PermanentCaptureService({
    operations: operations as never,
    payload: async () => ({ name: "Amp", data: payloadData }),
    irSlots: () => [],
  });
  const request = (mode: PermanentCaptureRequest["mode"] = "install"): PermanentCaptureRequest => ({
    requestId: "req-1",
    connectionId: "sim-connection",
    source: "library",
    capture: { captureId: "amp-a", version: "original", contentIdentity, ampId: "0a11ce01" },
    mode,
    ...(mode === "install"
      ? {}
      : { chosenAddress: { storage: "store" as const, number: 1 }, expectedIdentity: storeIdentity }),
  });
  return {
    service,
    request,
    entries,
    calls,
    setPayload: (next: Uint8Array) => {
      payloadData = next;
    },
  };
}

describe("permanent capture coordinator", () => {
  it("allocates a store number, resolves bytes, and confirms only the worker's fresh outcome", async () => {
    const h = harness();
    const outcome = await h.service.execute(h.request());
    expect(outcome).toMatchObject({ state: "confirmed", address: { storage: "store", number: 1 } });
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]?.capture.contentIdentity).toBe(contentIdentity);
    expect(h.entries[0]).toMatchObject({ number: 1, version: "original", identity: storeIdentity });
  });

  it("uses the User IR slot path when no capture store exists", async () => {
    const h = harness({ noStore: true });
    const outcome = await h.service.execute(h.request());
    expect(outcome).toMatchObject({ state: "confirmed", address: { storage: "ir-slot", number: 1 } });
    expect(h.calls[0]?.capture.captureId).toBe("amp-a");
  });

  it("refuses Full upload before sending when the current layout is absent", async () => {
    const h = harness({ missingLayout: true });
    const outcome = await h.service.execute({
      ...h.request(),
      capture: { ...h.request().capture, version: "full" },
    });
    expect(outcome.state).toBe("refused");
    expect(h.calls).toEqual([]);
  });

  it("refuses a stale connection without contacting the device", async () => {
    const h = harness();
    const outcome = await h.service.execute({ ...h.request(), connectionId: "old-connection" });
    expect(outcome.state).toBe("refused");
    expect(h.calls).toEqual([]);
  });

  it("adopts a matching entry after unknown instead of allocating a duplicate on retry", async () => {
    const h = harness({ unknownNext: true });
    const first = await h.service.execute(h.request());
    expect(first).toMatchObject({ state: "unknown", address: { storage: "store", number: 1 } });
    const retry = await h.service.execute(h.request());
    expect(retry).toMatchObject({ state: "unchanged", address: { storage: "store", number: 1 } });
    expect(h.calls).toHaveLength(1);
    expect(h.entries.filter((entry) => entry.number === 1)).toHaveLength(1);
  });

  it("keeps an explicit replacement's observed occupant facts in the confirmed outcome", async () => {
    const h = harness();
    await h.service.execute(h.request());
    const replacementData = wavFromSamples([0.9]);
    h.setPayload(replacementData);
    const replaced = await h.service.execute({
      ...h.request("replace"),
      capture: { ...h.request().capture, contentIdentity: inspectPayload(replacementData).contentId },
    });
    expect(replaced).toMatchObject({
      state: "confirmed",
      address: { storage: "store", number: 1 },
      replaced: { storage: "store", number: 1, identity: storeIdentity },
    });
  });

  it("preserves sibling versions in a version-region install", async () => {
    const h = harness({ region: true });
    await h.service.execute(h.request());
    const second = await h.service.execute({
      ...h.request(),
      requestId: "req-2",
      capture: { ...h.request().capture, version: "light16" },
    });
    expect(second).toMatchObject({ state: "confirmed", address: { storage: "store", number: 1 } });
    expect(h.entries.map((entry) => entry.version)).toEqual(["original", "light16"]);
    expect(h.entries.every((entry) => entry.ampId === "0a11ce01")).toBe(true);
  });
});
