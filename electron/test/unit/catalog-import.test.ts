import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CORE_MEMBERS, HLX_MEMBERS } from "../../src/domain/backend/catalog/catalogManifest";
import { CatalogImporter } from "../../src/main/services/catalog/CatalogImporter";
import { CatalogStore } from "../../src/main/services/catalog/CatalogStore";
import { cleanupRoots, disposableRoot } from "../fixtures/catalogHarness";
import { syntheticCatalog, type SyntheticCatalogOptions } from "../fixtures/catalogFixtures";

const roots: string[] = [];
let sequence = 0;

afterEach(() => cleanupRoots(roots));

function setup(options: SyntheticCatalogOptions = {}) {
  const root = disposableRoot(roots);
  const fixture = syntheticCatalog(path.join(root, "fixture-0"), options);
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({
    store,
    rendererRoot: fixture.renderer,
    now: () => new Date("2026-12-30T00:00:00.000Z"),
    randomId: () => String((sequence += 1)),
  });
  return { root, fixture, store, importer };
}

function more(root: string, index: number, options: SyntheticCatalogOptions = {}) {
  return syntheticCatalog(path.join(root, `fixture-${index}`), options);
}

describe("managed catalog import", () => {
  it("imports a complete synthetic source and keeps the snapshot after the source is deleted", async () => {
    const { fixture, store, importer } = setup();
    const result = await importer.importCatalog({ sourceDirectory: fixture.source });

    expect(result.state).toBe("activated");
    expect(result.catalogProfile).toBe("hx-edit-3.82");
    expect(result.importedMembers).toHaveLength(24);
    expect(result.missingOptional).toEqual([]);
    expect(result.missingCore).toEqual([]);
    expect(result.readiness?.map((item) => item.state)).toEqual(["available", "available", "available", "available"]);
    expect(result.pendingRestart).toBe(false);

    fs.rmSync(fixture.source, { recursive: true, force: true });
    const reopened = new CatalogStore({ root: store.root, rendererRoot: fixture.renderer });
    const active = await reopened.active();
    expect(active.status).toBe("valid");
    expect(active.status === "valid" && active.loaded.snapshot.generationId).toBe(result.generationId);
  });

  it("activates usable Core with optional gaps and records the missing members", async () => {
    const { fixture, store, importer } = setup({ omit: [...HLX_MEMBERS] });
    const result = await importer.importCatalog({ sourceDirectory: fixture.source });

    expect(result.state).toBe("activated");
    const readiness = Object.fromEntries((result.readiness ?? []).map((item) => [item.capability, item.state]));
    expect(readiness).toEqual({ core: "available", live: "available", hlx: "incomplete", floorArt: "available" });
    expect(result.missingOptional).toContain("HX_ModelCatalog.json");
    expect(result.message).toContain("Imported with gaps");
    expect((await store.active()).status).toBe("valid");
  });

  it("rejects a source missing a Core member without creating a generation", async () => {
    const { fixture, store, importer } = setup({ omit: ["HelixModelDefs.bin"] });
    const result = await importer.importCatalog({ sourceDirectory: fixture.source });

    expect(result.state).toBe("rejected");
    expect(result.missingCore).toEqual(["HelixModelDefs.bin"]);
    expect(result.message).toContain("HelixModelDefs.bin");
    expect(await store.active()).toEqual({ status: "none" });
    expect(await store.listGenerations()).toEqual([]);
  });

  it("rejects a source whose Core content is not a supported 3.82 catalog", async () => {
    const { fixture, store, importer } = setup({ corrupt: ["HX_ModelCatalog.bin"] });
    const result = await importer.importCatalog({ sourceDirectory: fixture.source });

    expect(result.state).toBe("rejected");
    expect(await store.active()).toEqual({ status: "none" });
  });

  it("detects a digest failure in the active generation instead of falling back", async () => {
    const { fixture, store, importer } = setup();
    const result = await importer.importCatalog({ sourceDirectory: fixture.source });
    expect(result.state).toBe("activated");
    const member = path.join(store.root, "generations", result.generationId ?? "", "files", "Helix.sym");
    fs.writeFileSync(member, '{"tampered":true}');

    const active = await store.active();
    expect(active.status).toBe("invalid");
    if (active.status === "invalid") expect(active.reason).toContain("integrity");
  });

  it("cancels without activating anything", async () => {
    const { fixture, store, importer } = setup();
    const controller = new AbortController();
    controller.abort();
    const result = await importer.importCatalog({ sourceDirectory: fixture.source, signal: controller.signal });

    expect(result.state).toBe("cancelled");
    expect(await store.active()).toEqual({ status: "none" });
  });

  it("keeps the previous generation when the destination cannot be written", async () => {
    if (process.platform === "win32") return;
    const { root, fixture, store, importer } = setup();
    const first = await importer.importCatalog({ sourceDirectory: fixture.source });
    expect(first.state).toBe("activated");
    const next = more(root, 1);
    fs.chmodSync(store.root, 0o500);
    let second;
    try {
      second = await importer.importCatalog({ sourceDirectory: next.source });
    } finally {
      fs.chmodSync(store.root, 0o700);
    }
    expect(second.state).toBe("failed");
    const active = await store.active();
    expect(active.status).toBe("valid");
    expect(active.status === "valid" && active.loaded.snapshot.generationId).toBe(first.generationId);
  });

  it("retries a rejected source and then activates a good one", async () => {
    const { root, fixture, store, importer } = setup();
    const bad = more(root, 1, { omit: ["HelixControls.json"] });
    expect((await importer.importCatalog({ sourceDirectory: bad.source })).state).toBe("rejected");
    const good = more(root, 2);
    const result = await importer.importCatalog({ sourceDirectory: good.source });
    expect(result.state).toBe("activated");
    expect((await store.active()).status).toBe("valid");
  });

  it("ignores and removes an abandoned staging folder after a simulated interruption", async () => {
    const { fixture, store, importer } = setup();
    const first = await importer.importCatalog({ sourceDirectory: fixture.source });
    const abandoned = path.join(store.root, ".staging-interrupted");
    fs.mkdirSync(path.join(abandoned, "files"), { recursive: true });
    fs.writeFileSync(path.join(abandoned, "files", "Helix.sym"), "partial");
    await store.cleanupAbandonedStaging();
    expect(fs.existsSync(abandoned)).toBe(false);
    const active = await store.active();
    expect(active.status === "valid" && active.loaded.snapshot.generationId).toBe(first.generationId);
  });

  it("rejects a second overlapping import while one is in progress", async () => {
    const { fixture, importer } = setup();
    const first = importer.importCatalog({ sourceDirectory: fixture.source });
    const second = await importer.importCatalog({ sourceDirectory: fixture.source });
    expect(second.state).toBe("rejected");
    expect(second.message).toContain("already in progress");
    expect((await first).state).toBe("activated");
  });

  it("repairs a Core-only catalog additively from a source that only supplies the optional set", async () => {
    const { root, fixture, importer } = setup({ omit: [...HLX_MEMBERS] });
    const first = await importer.importCatalog({ sourceDirectory: fixture.source });
    expect(first.state).toBe("activated");
    expect(first.readiness?.find((item) => item.capability === "hlx")?.state).toBe("incomplete");

    const optionalOnly = more(root, 1, { omit: [...CORE_MEMBERS] });
    const repaired = await importer.importCatalog({ sourceDirectory: optionalOnly.source, mode: "repair" });
    expect(repaired.state).toBe("activated");
    expect(repaired.importedMembers).toHaveLength(24);
    expect(repaired.readiness?.every((item) => item.state === "available")).toBe(true);
  });

  it("flags a pending restart when a session already holds a generation", async () => {
    const { fixture, store, importer } = setup();
    const first = await importer.importCatalog({ sourceDirectory: fixture.source });
    const second = await importer.importCatalog({
      sourceDirectory: fixture.source,
      sessionGenerationId: first.generationId ?? null,
    });
    expect(second.state).toBe("activated");
    expect(second.pendingRestart).toBe(true);
    expect(second.message).toContain("Restart");
    const state = await store.readState();
    expect(state.state?.pendingRestartGeneration).toBe(second.generationId);
    expect(second.generationId).not.toBe(first.generationId);
  });
});
