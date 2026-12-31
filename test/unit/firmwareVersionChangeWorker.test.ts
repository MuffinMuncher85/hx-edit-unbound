import { describe, expect, it } from "vitest";

import { VersionChangeService } from "../../src/main/services/floor/VersionChangeService";
import {
  VersionChangeWorker,
  type VersionChangeContext,
  type VersionChangeDevicePort,
} from "../../src/main/services/floor/VersionChangeWorker";
import type { VersionChangePlan } from "../../src/shared/types/floorCaptureIdentity";
import type { CaptureKind } from "../../src/shared/types/floorFirmware";

function makePlan(overrides: Partial<VersionChangePlan> = {}): VersionChangePlan {
  return {
    presetId: "0:1",
    blockId: "amp-1",
    currentVersion: "light16",
    targetVersion: "light14",
    currentSnapshot: "s1",
    snapshots: [
      { snapshotId: "s1", snapshotName: "Clean", effectiveAmpNumber: 1, needsWrite: true },
      { snapshotId: "s2", snapshotName: "Solo", effectiveAmpNumber: 2, needsWrite: false },
    ],
    modelControllers: [{ kind: "exp-1" }],
    blockers: [],
    writesAllowed: true,
    expectedRevision: "rev-1",
    expectedLoadContext: "load-1",
    ...overrides,
  };
}

function fakePort() {
  let context: VersionChangeContext = {
    presetId: "0:1",
    revision: "rev-1",
    loadContext: "load-1",
    snapshotId: "s0",
    snapshotEdits: "recall",
  };
  let version: CaptureKind = "light16";
  const snapshots: Record<string, number> = { s1: 4, s2: 2 };
  const controllers: Record<string, number> = { "exp-1": 1 };
  const writes: string[] = [];
  let changeControllerOnVersion = false;
  const port: VersionChangeDevicePort = {
    context: () => context,
    readVersion: () => version,
    writeVersion: (_id, next) => {
      writes.push(`version:${next}`);
      version = next;
      if (changeControllerOnVersion) controllers["exp-1"] = 9;
      return { ok: true };
    },
    readSnapshotAmp: (id) => snapshots[id] ?? null,
    writeSnapshotAmp: (id, next) => {
      writes.push(`snapshot:${id}:${next}`);
      snapshots[id] = next;
      return { ok: true };
    },
    readController: (kind) => controllers[kind] ?? null,
    writeController: (kind, next) => {
      writes.push(`controller:${kind}:${next}`);
      controllers[kind] = next;
      return { ok: true };
    },
    recall: (id) => {
      writes.push(`recall:${id}`);
      return true;
    },
  };
  return {
    port,
    writes,
    setContext: (next: VersionChangeContext) => {
      context = next;
    },
    setVersion: (next: CaptureKind) => {
      version = next;
    },
    setControllerDrift: () => {
      changeControllerOnVersion = true;
    },
  };
}

describe("version-change worker", () => {
  it("rechecks the preset/revision/load context and performs no write for a stale or blocked plan", () => {
    const stale = fakePort();
    stale.setContext({ ...stale.port.context(), revision: "rev-2" });
    const fresh = fakePort();
    const result = new VersionChangeWorker().run(makePlan(), true, stale.port);
    expect(result.outcomes[0]?.state).toBe("refused");
    expect(stale.writes).toHaveLength(0);
    const blocked = new VersionChangeWorker().run(makePlan({ writesAllowed: false }), true, fresh.port);
    expect(blocked.canPutBack).toBe(false);
    expect(fresh.writes).toHaveLength(0);
  });

  it("requires confirmation for a multi-step version change", () => {
    const fake = fakePort();
    const result = new VersionChangeWorker().run(makePlan(), false, fake.port);
    expect(result.outcomes[0]?.state).toBe("refused");
    expect(fake.writes).toHaveLength(0);
  });

  it("reads back the version, snapshot amp and controllers, restores the start snapshot and offers put-back", () => {
    const fake = fakePort();
    const result = new VersionChangeWorker().run(makePlan(), true, fake.port);
    expect(result.outcomes.map((item) => item.state)).toEqual(["confirmed", "confirmed", "confirmed"]);
    expect(fake.writes).toEqual(["version:light14", "snapshot:s1:1", "recall:s0"]);
    expect(result.putBack).toEqual({
      version: "light16",
      snapshots: [{ snapshotId: "s1", ampNumber: 4 }],
      controllers: [],
    });
    expect(result.canPutBack).toBe(true);
    expect(result.multiStep).toBe(true);
    expect(result.undoNotice).toContain("not one undo entry");
  });

  it("restores a controller that changed during the version write", () => {
    const fake = fakePort();
    fake.setControllerDrift();
    const result = new VersionChangeWorker().run(makePlan(), true, fake.port);
    expect(fake.writes).toContain("controller:exp-1:1");
    expect(result.putBack.controllers).toEqual([{ kind: "exp-1", ampNumber: 9 }]);
    expect(result.outcomes.some((item) => item.target === "controller" && item.state === "confirmed")).toBe(true);
  });

  it("stops after an uncertain write instead of claiming success or applying later steps", () => {
    const fake = fakePort();
    fake.port.writeVersion = () => ({ ok: false, outcome: "unknown", detail: "The reply was lost." });
    const result = new VersionChangeWorker().run(makePlan(), true, fake.port);
    expect(result.outcomes[0]?.state).toBe("unknown");
    expect(fake.writes).not.toContain("snapshot:s1:1");
    expect(result.canPutBack).toBe(false);
  });

  it("refuses before a write when the installed-version read lacks the target", () => {
    const fake = fakePort();
    fake.port.readInstalledVersions = () => ["original", "light16"];
    const result = new VersionChangeWorker().run(makePlan(), true, fake.port);
    expect(result.outcomes[0]).toMatchObject({ state: "refused" });
    expect(result.outcomes[0]?.detail).toContain("blocked");
    expect(fake.writes).toHaveLength(0);
  });
});

describe("version-change coordinator", () => {
  it("publishes progress and the final read-back result", () => {
    const fake = fakePort();
    const messages: string[] = [];
    const service = new VersionChangeService(new VersionChangeWorker(), (message) => messages.push(message.type));
    const result = service.execute(makePlan(), true, fake.port);
    expect(result.restored).toBe(true);
    expect(messages.at(-1)).toBe("versionChange");
    expect(messages.slice(0, 3)).toEqual(["versionChangePlan", "versionChangeProgress", "versionChangeProgress"]);
  });
});
