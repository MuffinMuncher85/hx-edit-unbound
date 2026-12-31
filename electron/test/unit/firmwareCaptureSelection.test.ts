import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CaptureSelectionService } from "../../src/renderer/workbench/services/CaptureSelectionService";
import { selectAllVisibleSlots, visibleFloorSlots } from "../../src/renderer/workbench/services/FloorSlotsSelection";
import type { LibrarySlotView } from "../../src/renderer/workbench/components/views/library/libraryTypes";
import { LiveLibraryService } from "../../src/main/services/LiveLibraryService";
import { loadManyAction } from "../../src/main/services/LiveSlotCaptureActions";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function nam(name: string): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      architecture: "WaveNet",
      weights: [0.1, 0.2],
      metadata: { gear_type: "amp", name },
    }),
  );
}

function slotRow(slot: number, name: string, extra: Partial<LibrarySlotView> = {}): LibrarySlotView {
  return {
    slot,
    name,
    kind: "capture",
    here: false,
    users: [],
    libRow: null,
    version: null,
    pictureUrls: [],
    ...extra,
  } as LibrarySlotView;
}

describe("capture multi-selection", () => {
  it("handles single, additive and anchor-based range clicks against the shown order", () => {
    const visible = ["a", "b", "c", "d"];
    const selection = new CaptureSelectionService();
    selection.click(visible, "a");
    expect(selection.ids(visible)).toEqual(["a"]);
    selection.click(visible, "c", { additive: true });
    expect(selection.ids(visible)).toEqual(["a", "c"]);
    selection.click(visible, "d", { range: true });
    expect(selection.ids(visible)).toEqual(["c", "d"]);
    selection.click(visible, "b", { range: true, additive: true });
    expect(selection.ids(visible)).toEqual(["b", "c", "d"]);
    selection.click(visible, "c", { additive: true });
    expect(selection.ids(visible)).toEqual(["b", "d"]);
    selection.click(visible, "missing");
    expect(selection.ids(visible)).toEqual(["b", "d"]);
  });

  it("never selects hidden rows and clears stale selections after a filter changes", () => {
    const selection = new CaptureSelectionService();
    selection.click(["a", "b"], "a");
    selection.click(["a", "b"], "b", { additive: true });
    selection.prune(["b"]);
    expect(selection.ids(["a", "b"])).toEqual(["b"]);
    selection.selectAll(["b", "c"]);
    expect(selection.ids(["a", "b", "c"])).toEqual(["b", "c"]);
    selection.clear();
    expect(selection.ids(["a", "b", "c"])).toEqual([]);
  });
});

describe("visible Floor slot selection", () => {
  const rows = [
    slotRow(3, "Clean Amp"),
    slotRow(5, "Crunch", { kind: "ir" }),
    slotRow(8, "Clean Cab", { here: true }),
    slotRow(9, "Clean Lead", { kind: "ir" }),
  ];

  it("derives all-shown from the current filter and search rather than remembered rows", () => {
    expect(visibleFloorSlots(rows, { filter: "all", query: "clean" }).map((row) => row.slot)).toEqual([3, 8, 9]);
    expect(visibleFloorSlots(rows, { filter: "irs", query: "clean" }).map((row) => row.slot)).toEqual([9]);
    expect(visibleFloorSlots(rows, { filter: "all", query: "8" }).map((row) => row.slot)).toEqual([8]);
    expect(visibleFloorSlots(rows, { filter: "free", query: "" })).toEqual([]);
    expect(selectAllVisibleSlots(rows, { filter: "all", query: "clean" })).toEqual([3, 9]);
    expect(selectAllVisibleSlots(rows, { filter: "all", query: "" })).toEqual([3, 5, 9]);
  });
});

describe("selected capture actions", () => {
  it("removes each chosen local capture and reports every success or missing item", async () => {
    const root = mkdtempSync(join(tmpdir(), "hx-firmware-selection-"));
    roots.push(root);
    const service = new LiveLibraryService({ folder: join(root, "NAM Library") });
    const first = await service.importNam(nam("First"), "First.nam");
    const second = await service.importNam(nam("Second"), "Second.nam");
    const ids = [first, second].map((messages) => {
      const found = messages.find((message) => message.type === "library") as
        { library?: { rows?: { id?: string }[] } } | undefined;
      return found?.library?.rows?.at(-1)?.id ?? "";
    });
    const messages = await service.handle("library", {
      do: "removeMany",
      ids: [ids[0], "f".repeat(64), ids[1]],
    });
    const notices = messages.filter((message) => message.type === "notice").map((message) => message.text);
    expect(notices.join(" ")).toContain("Removed “First”");
    expect(notices.join(" ")).toContain("no longer in the library");
    expect(notices.join(" ")).toContain("Removed “Second”");
    expect(service.view().rows).toEqual([]);
  });

  it("places each selected capture separately and leaves success visible when another fails", async () => {
    const notices: string[] = [];
    let nextSlot = 1;
    const fake = {
      host: { syncEpoch: "live" },
      entry: (id: string) =>
        id === "a"
          ? { name: "Alpha", irSlots: [] }
          : id === "b"
            ? { name: "Broken", irSlots: [] }
            : id === "c"
              ? { name: "Gamma", irSlots: [] }
              : null,
      payloads: {
        payloadFor: async (id: string) => {
          if (id === "b") throw new Error("conversion unavailable");
          return { name: id, samples: [], contentId: id };
        },
      },
      permanentCapture: async (request: { requestId: string; capture: unknown }) => ({
        operationId: 1,
        requestId: request.requestId,
        capture: request.capture,
        state: "confirmed",
        address: { storage: "ir-slot", number: nextSlot++ },
      }),
      notice: (text: string) => {
        notices.push(text);
        return [{ type: "notice", text }];
      },
      sessionStatus: () => [{ type: "session", kind: "status" }],
      stateMessage: () => [],
      libraryMessages: () => [],
      sync: () => true,
      applyState: () => undefined,
    };
    const result = await loadManyAction(fake as never, ["a", "b", "c"]);
    expect(notices.join(" ")).toContain("Placed “Alpha” is now in User IR slot 1");
    expect(notices.join(" ")).toContain("Could not place “Broken”: conversion unavailable");
    expect(notices.join(" ")).toContain("Placed “Gamma” is now in User IR slot 2");
    expect(result.some((message) => message.type === "notice")).toBe(true);
  });
});
