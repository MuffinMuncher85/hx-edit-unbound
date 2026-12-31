import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(path, "utf8");
}

describe("permanent capture process boundary", () => {
  it("keeps drop and library placement on the coordinator instead of direct device adapters", () => {
    const imports = source("src/main/services/LiveSlotImports.ts");
    const capture = imports.slice(
      imports.indexOf("export async function importCaptureAction"),
      imports.indexOf("/** Imports the IR action"),
    );
    expect(capture).not.toContain(".installSlot(");
    expect(capture).not.toContain("storeAdapter");
    expect(capture).toContain("permanentCapture");
    const actions = source("src/main/services/LiveSlotCaptureActions.ts");
    const place = actions.slice(
      actions.indexOf("async function placeOneCapture"),
      actions.indexOf("/** Loads the into slot"),
    );
    expect(place).toContain("permanentCapture");
    expect(place).not.toContain("installPut");
    expect(place).not.toContain("freeSlots");
  });

  it("does not let renderer destination models write to either storage directly", () => {
    const model = source("src/renderer/workbench/services/CaptureLibraryModels.ts");
    expect(model).toContain("requiredCaptureStorage");
    expect(model).not.toContain("installSlot");
    expect(model).not.toContain("CaptureStoreWorkerAdapter");
    expect(model).not.toContain("slots.install");
    const transfer = source("src/renderer/workbench/services/CaptureTransferModels.ts");
    expect(transfer).not.toContain("requiredCaptureStorage");
    expect(transfer).toContain("confirmedAddress");
  });
});
