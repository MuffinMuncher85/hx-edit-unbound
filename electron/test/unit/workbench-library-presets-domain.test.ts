import { describe, expect, it } from "vitest";

import * as chainIndex from "../../src/domain/workbench/chain";
import * as historyIndex from "../../src/domain/workbench/history";
import * as libraryIndex from "../../src/domain/workbench/library";
import {
  workbenchFirmwareNote,
  workbenchLibraryWords,
  workbenchStatusFor,
  workbenchStatusOwner,
} from "../../src/domain/workbench/library/notices";
import {
  workbenchFreeRanges,
  workbenchLoadedUse,
  workbenchSlotCount,
  workbenchSlotRows,
  workbenchSlotUsers,
  workbenchUnusedVersions,
  workbenchVersionPlace,
} from "../../src/domain/workbench/library/slots";
import {
  WORKBENCH_NAME_LIMITS,
  workbenchNameDone,
  workbenchNameTyped,
  workbenchPendingHere,
  workbenchPendingNamed,
} from "../../src/domain/workbench/presets/names";
import {
  WORKBENCH_LOAD_SETTLE_MS,
  WORKBENCH_PREVIEW_END_WAIT_MS,
  WORKBENCH_PREVIEW_END_MS,
  WORKBENCH_PREVIEW_STEP_MS,
  workbenchPreviewMark,
  workbenchPreviewOn,
  workbenchSaveHold,
  workbenchSettledMark,
  workbenchUnsaved,
} from "../../src/domain/workbench/presets/save-state";
import {
  WORKBENCH_BACK_MS,
  WORKBENCH_BACK_TRIES,
  workbenchBackAsk,
  workbenchSetlistCount,
  workbenchSetlistName,
} from "../../src/domain/workbench/presets/setlists";

describe("library status words", () => {
  it("tracks the owner of a status line and shows it only on its page", () => {
    expect(libraryIndex.workbenchStatusOwner).toBe(workbenchStatusOwner);
    const track = workbenchStatusOwner(null, "Saved", "level");
    expect(track).toEqual({ text: "Saved", page: "level" });
    expect(workbenchStatusOwner(track, "Saved", "library")).toBe(track);
    expect(workbenchStatusOwner(track, "Other", "library")).toEqual({ text: "Other", page: "library" });
    expect(workbenchStatusOwner(track, 7, "library")).toEqual({ text: "", page: "library" });
    expect(workbenchStatusFor(track, "level")).toBe("Saved");
    expect(workbenchStatusFor(track, "library")).toBe("");
    expect(workbenchStatusFor(null, "level")).toBe("");
  });

  it("chooses the library empty-state words", () => {
    const words = { empty: "Empty", none: "No match" };
    expect(workbenchLibraryWords(undefined, 0, 0, words)).toEqual({ trouble: "", empty: "Empty" });
    expect(workbenchLibraryWords({ rowCount: 0 }, 0, 0, words)).toEqual({ trouble: "", empty: "Empty" });
    expect(workbenchLibraryWords({ problem: "bad" }, 0, 0, words)).toEqual({ trouble: "", empty: "Empty" });
    expect(workbenchLibraryWords({ problem: { text: "Cannot read" } }, 0, 0, words)).toEqual({
      trouble: "Cannot read",
      empty: "",
    });
    expect(workbenchLibraryWords({ problem: { text: 42 } }, 0, 0, words)).toEqual({ trouble: "", empty: "Empty" });
    expect(workbenchLibraryWords({ problem: { text: "Cannot read" } }, 3, 0, words)).toEqual({
      trouble: "Cannot read",
      empty: "No match",
    });
    expect(workbenchLibraryWords({}, 3, 2, words)).toEqual({ trouble: "", empty: "" });
    expect(workbenchLibraryWords({ problem: { text: "Cannot read" } }, 3, 2, words)).toEqual({
      trouble: "Cannot read",
      empty: "",
    });
  });

  it("shows a firmware notice until it is dismissed", () => {
    expect(workbenchFirmwareNote(null, "old")).toBe("");
    expect(workbenchFirmwareNote({ firmwareNotice: 7 }, "old")).toBe("");
    expect(workbenchFirmwareNote({ firmwareNotice: "Update" }, "Update")).toBe("");
    expect(workbenchFirmwareNote({ firmwareNotice: "Update" }, "Other")).toBe("Update");
    expect(workbenchFirmwareNote({ firmwareNotice: "Update" }, undefined)).toBe("Update");
  });
});

describe("library slots", () => {
  it("merges IR, other and capture slot rows in slot order", () => {
    const rows = workbenchSlotRows(
      [
        { slot: 3, name: "Capture", icon: "icon", gear: "amp" },
        { slot: 0, name: "Too low" },
        { slot: 128, name: "Too high" },
        { slot: 2.5, name: "Fraction" },
        null,
        { slot: 1, name: "Plain" },
      ],
      [{ slot: 3, name: "IR Three" }, { slot: 5, name: "IR Five" }, null, { slot: 0, name: "Bad IR" }],
      [{ slot: 2, name: "Other" }, { slot: 3, name: "Other Three" }, null, { slot: 129, name: "Bad other" }],
    );
    expect(rows).toEqual([
      { slot: 1, name: "Plain", kind: "capture", icon: "", gear: "" },
      { slot: 2, name: "Other", kind: "capture", icon: "", gear: "" },
      { slot: 3, name: "Capture", kind: "capture", icon: "icon", gear: "amp" },
      { slot: 5, name: "IR Five", kind: "ir" },
    ]);
    expect(workbenchSlotRows(undefined, "x", null)).toEqual([]);
    expect(workbenchSlotCount(undefined, undefined, undefined)).toEqual({ captures: 0, irs: 0, used: 0 });
    expect(workbenchSlotCount([{ slot: 1 }], [{ slot: 1 }, { slot: 2 }], [{ slot: 3 }])).toEqual({
      captures: 2,
      irs: 1,
      used: 3,
    });
  });

  it("finds free slot ranges", () => {
    expect(workbenchFreeRanges([1, 3], 4)).toEqual([
      [2, 2],
      [4, 4],
    ]);
    expect(workbenchFreeRanges([], 4)).toEqual([[1, 4]]);
    expect(workbenchFreeRanges([1, 2], 2)).toEqual([]);
    expect(workbenchFreeRanges([2], 0)).toEqual([]);
    expect(workbenchFreeRanges(new Set([1, 2]))).toEqual([[3, 127]]);
  });

  it("lists slot users except the loaded preset", () => {
    const usage = [
      { setlist: 0, preset: 1, name: "A", slots: [3] },
      { setlist: 0, preset: 2, name: "B", slots: [3, 4] },
      { setlist: 1, preset: 1, name: "C", slots: [4] },
      { setlist: 0, preset: 3, name: "D", slots: null },
      null,
    ];
    expect(workbenchSlotUsers(usage, 3, null)).toEqual([
      { setlist: 0, preset: 1, name: "A" },
      { setlist: 0, preset: 2, name: "B" },
    ]);
    expect(workbenchSlotUsers(usage, 3, { setlist: 0, number: 2 })).toEqual([{ setlist: 0, preset: 1, name: "A" }]);
    expect(workbenchSlotUsers("x", 3, null)).toEqual([]);
    expect(workbenchLoadedUse(usage, { setlist: 0, number: 2 })).toEqual(usage[1]);
    expect(workbenchLoadedUse(usage, null)).toBeNull();
    expect(workbenchLoadedUse("x", { setlist: 0, number: 2 })).toBeNull();
    expect(workbenchLoadedUse(usage, { setlist: 0, number: 9 })).toBeNull();
  });

  it("says where an IR version lives and whether it can be removed", () => {
    expect(workbenchVersionPlace(null, null, null, null)).toEqual({
      slots: [],
      presets: 0,
      removable: false,
      text: "Only on this PC",
    });
    expect(workbenchVersionPlace([3, 3, 0, 4, 128], null, null, null)).toEqual({
      slots: [3, 4],
      presets: 0,
      removable: true,
      text: "On the Floor: slots 3, 4 · no presets",
    });
    const usage = [
      { setlist: 0, preset: 1, name: "A", slots: [3] },
      { setlist: 0, preset: 2, name: "B", slots: [3, 4] },
      { setlist: 0, preset: 2, name: "B", slots: [4] },
    ];
    expect(workbenchVersionPlace([3, 4], usage, null, null)).toEqual({
      slots: [3, 4],
      presets: 2,
      removable: false,
      text: "On the Floor: slots 3, 4 · 2 presets",
    });
    expect(workbenchVersionPlace([3], usage, { setlist: 0, number: 1 }, null)).toEqual({
      slots: [3],
      presets: 2,
      removable: false,
      text: "On the Floor: slot 3 · 2 presets",
    });
    expect(workbenchVersionPlace([3], usage, null, [3])).toEqual({
      slots: [3],
      presets: 3,
      removable: false,
      text: "On the Floor: slot 3 · 3 presets",
    });
    expect(workbenchVersionPlace([4], usage, { setlist: 0, number: 2 }, null)).toEqual({
      slots: [4],
      presets: 1,
      removable: false,
      text: "On the Floor: slot 4 · 1 preset",
    });
    expect(workbenchVersionPlace([3], usage, { setlist: 0, number: 2 }, null)).toEqual({
      slots: [3],
      presets: 2,
      removable: false,
      text: "On the Floor: slot 3 · 2 presets",
    });
    expect(workbenchVersionPlace([3], [], null, [1])).toEqual({
      slots: [3],
      presets: 0,
      removable: true,
      text: "On the Floor: slot 3 · no presets",
    });
  });

  it("finds unused versions", () => {
    const rows = [
      { id: "a", version: "2", here: false, users: [] },
      { id: "b", version: "original", here: false, users: [] },
      { id: "c", version: "2", here: true, users: [] },
      { id: "d", version: "2", here: false, users: [{}] },
      { id: "e", version: "2", here: false, users: [] },
      { id: "f", here: false, users: [] },
    ];
    expect(workbenchUnusedVersions(rows).map((entry) => entry.id)).toEqual(["a", "e"]);
    expect(workbenchUnusedVersions("x")).toEqual([]);
  });
});

describe("preset and snapshot names", () => {
  it("strips non-printable characters and limits the length", () => {
    expect(WORKBENCH_NAME_LIMITS).toEqual({ preset: 16, snapshot: 10 });
    expect(workbenchNameTyped("Caf\u00e9\t\n", 16)).toBe("Caf");
    expect(workbenchNameTyped(null, 4)).toBe("");
    expect(workbenchNameTyped(undefined, 4)).toBe("");
    expect(workbenchNameTyped(1234, 2)).toBe("12");
    expect(workbenchNameTyped("  lead  ", 10)).toBe("  lead  ");
    expect(workbenchNameTyped("abcdef", 4)).toBe("abcd");
  });

  it("accepts a changed name and rejects an empty or unchanged one", () => {
    expect(workbenchNameDone("Lead   ", "Lead", 16)).toBeNull();
    expect(workbenchNameDone("  Lead  ", "Lead", 16)).toBe("  Lead");
    expect(workbenchNameDone(" Lead", "Lead", 16)).toBe(" Lead");
    expect(workbenchNameDone("     ", "Lead", 16)).toBeNull();
    expect(workbenchNameDone("Other", "Other", 16)).toBeNull();
    expect(workbenchNameDone("New", null, 16)).toBe("New");
    expect(workbenchNameDone("caf\u00e9", "x", 16)).toBe("caf");
  });

  it("tracks a pending name until it is stored", () => {
    expect(workbenchPendingNamed(null, "Lead", "Lead")).toBeNull();
    expect(workbenchPendingNamed("", "Lead", "Lead")).toBeNull();
    expect(workbenchPendingNamed("0:1", "Lead  ", "Lead")).toBeNull();
    expect(workbenchPendingNamed("0:1", "   ", "Lead")).toBeNull();
    expect(workbenchPendingNamed("0:1", "Lead  ", "Lead")).toBeNull();
    expect(workbenchPendingNamed("0:1", " Lead ", "Lead")).toEqual({ key: "0:1", name: " Lead" });
    expect(workbenchPendingNamed("0:1", null, "Lead")).toBeNull();
    expect(workbenchPendingNamed("0:1", "New", null)).toEqual({ key: "0:1", name: "New" });
    expect(workbenchPendingNamed("0:1", 7, null)).toEqual({ key: "0:1", name: "7" });
    expect(workbenchPendingHere({ key: "0:1", name: "New" }, "0:1")).toEqual({ key: "0:1", name: "New" });
    expect(workbenchPendingHere({ key: "0:1", name: "New" }, "0:2")).toBeNull();
    expect(workbenchPendingHere(null, "0:1")).toBeNull();
    expect(workbenchPendingHere({ key: "0:1", name: "New" }, "")).toBeNull();
  });
});

describe("saved and preview state", () => {
  it("marks a preset unsaved only when its undo position moved", () => {
    expect(workbenchUnsaved(5, "0:1", { key: "0:1", at: 5 })).toBe(false);
    expect(workbenchUnsaved(6, "0:1", { key: "0:1", at: 5 })).toBe(true);
    expect(workbenchUnsaved(6, "", { key: "0:1", at: 5 })).toBe(false);
    expect(workbenchUnsaved("6", "0:1", { key: "0:1", at: 5 })).toBe(false);
    expect(workbenchUnsaved(6, "0:1", null)).toBe(false);
    expect(workbenchUnsaved(6, "0:1", { key: "0:2", at: 5 })).toBe(false);
    expect(workbenchUnsaved(6, "0:1", { key: "0:1", at: null })).toBe(false);
  });

  it("moves the saved mark when a load settles", () => {
    expect(WORKBENCH_LOAD_SETTLE_MS).toBe(2500);
    const mark = { key: "0:1", at: 5, settle: 100 };
    expect(workbenchSettledMark(null, "0:1", 6, 50, null)).toBeNull();
    expect(workbenchSettledMark(mark, "0:2", 6, 50, null)).toBe(mark);
    expect(workbenchSettledMark({ key: "0:1", at: 5 }, "0:1", 6, 50, null)).toEqual({ key: "0:1", at: 5 });
    expect(workbenchSettledMark(mark, "0:1", 6, 101, null)).toBe(mark);
    expect(workbenchSettledMark(mark, "0:1", "6", 50, null)).toBe(mark);
    expect(workbenchSettledMark(mark, "0:1", 5, 50, null)).toBe(mark);
    expect(workbenchSettledMark(mark, "0:1", 6, 50, 99)).toBe(mark);
    expect(workbenchSettledMark({ key: "0:1", at: 5, settle: 3000 }, "0:1", 6, 1000, 10)).toEqual({
      key: "0:1",
      at: 6,
      settle: 3000,
    });
  });

  it("moves the saved mark when a preview returns from its start position", () => {
    expect(WORKBENCH_PREVIEW_END_MS).toBe(8000);
    const mark = { key: "0:1", at: 5 };
    const ended = { from: 5, to: 7, at: 100 };
    expect(workbenchPreviewMark(null, "0:1", 7, ended, 100)).toBeNull();
    expect(workbenchPreviewMark(mark, "0:2", 7, ended, 100)).toBe(mark);
    expect(workbenchPreviewMark(mark, "0:1", 7, null, 100)).toBe(mark);
    expect(workbenchPreviewMark(mark, "0:1", 7, { from: 5, to: 7 }, 100)).toBe(mark);
    expect(workbenchPreviewMark(mark, "0:1", 7, ended, 8101)).toBe(mark);
    expect(workbenchPreviewMark(mark, "0:1", 7, { from: 4, to: 7, at: 100 }, 100)).toBe(mark);
    expect(workbenchPreviewMark(mark, "0:1", 8, ended, 100)).toBe(mark);
    expect(workbenchPreviewMark(mark, "0:1", 7, ended, 100)).toEqual({ key: "0:1", at: 7 });
  });

  it("decides which surface is playing a preview", () => {
    expect(workbenchPreviewOn(null, null, null)).toBe("");
    expect(workbenchPreviewOn({ previewing: false }, {}, {})).toBe("");
    expect(workbenchPreviewOn({}, { trial: 1 }, null)).toBe("library");
    expect(workbenchPreviewOn({ previewing: true }, { trial: null }, null)).toBe("session");
    expect(workbenchPreviewOn({ previewing: false }, { trial: 1 }, null)).toBe("library");
    expect(workbenchPreviewOn({ previewing: true }, null, { trial: 1, tray: [{ state: "ready", trial: 1 }] })).toBe(
      "tray",
    );
    expect(workbenchPreviewOn({ previewing: true }, null, { trial: 1, tray: [{ state: "ready", trial: 2 }] })).toBe(
      "session",
    );
    expect(workbenchPreviewOn({ previewing: true }, null, { trial: 1, tray: [{ state: "failed", trial: 1 }] })).toBe(
      "session",
    );
    expect(workbenchPreviewOn({ previewing: true }, null, { trial: 1, tray: null as unknown as unknown[] })).toBe(
      "session",
    );
    expect(workbenchPreviewOn({ previewing: false }, null, { trial: 1, tray: [] })).toBe("");
  });

  it("holds a save while a preview ends and then gives up", () => {
    expect(WORKBENCH_PREVIEW_END_WAIT_MS).toBe(10000);
    expect(WORKBENCH_PREVIEW_STEP_MS).toBe(1500);
    const held = { since: 10, until: 100, offAt: 0 };
    expect(workbenchSaveHold(held, 50, "on", null, null)).toEqual({ next: "wait", offAt: 0 });
    expect(workbenchSaveHold(held, 101, "on", null, null)).toEqual({ next: "give-up", offAt: 0 });
    expect(workbenchSaveHold(held, 50, "", 5, null)).toEqual({ next: "save", offAt: 50 });
    expect(workbenchSaveHold({ ...held, offAt: 20 }, 30, "", 5, null)).toEqual({ next: "save", offAt: 20 });
    expect(workbenchSaveHold(held, 50, "", 7, { at: 9, to: 7 })).toEqual({ next: "save", offAt: 50 });
    expect(workbenchSaveHold(held, 50, "", 6, { at: 10, to: 7 })).toEqual({ next: "wait", offAt: 50 });
    expect(workbenchSaveHold(held, 50, "", 7, { at: 10, to: 7 })).toEqual({ next: "save", offAt: 50 });
    expect(workbenchSaveHold({ ...held, offAt: 20 }, 1520, "", 6, { at: 10, to: 7 })).toEqual({
      next: "save",
      offAt: 20,
    });
    expect(workbenchSaveHold(held, 50, "", 6, { at: 10 })).toEqual({ next: "save", offAt: 50 });
  });
});

describe("setlist navigation", () => {
  it("asks for the loaded setlist back with backoff and a retry limit", () => {
    expect(WORKBENCH_BACK_MS).toBe(3000);
    expect(WORKBENCH_BACK_TRIES).toBe(5);
    expect(workbenchBackAsk({ looking: 1, loaded: 0, shown: 1, now: 0 })).toEqual({
      ask: false,
      tries: { word: "", count: 0 },
    });
    expect(workbenchBackAsk({ looking: null, loaded: 1, shown: 1, now: 0 })).toEqual({
      ask: false,
      tries: { word: "", count: 0 },
    });
    expect(workbenchBackAsk({ looking: null, loaded: 1.5, shown: 0, now: 0 })).toEqual({
      ask: false,
      tries: { word: "", count: 0 },
    });
    expect(workbenchBackAsk({ looking: null, loaded: 0, shown: 1, now: 0 })).toEqual({
      ask: true,
      tries: { word: "1>0", count: 1 },
    });
    expect(
      workbenchBackAsk({
        looking: null,
        loaded: 0,
        shown: 1,
        now: 100,
        askedAt: 2830,
        tries: { word: "1>0", count: 1 },
      }),
    ).toEqual({ ask: false, tries: { word: "1>0", count: 1 } });
    expect(
      workbenchBackAsk({
        looking: null,
        loaded: 0,
        shown: 1,
        now: 5000,
        askedAt: 1000,
        tries: { word: "1>0", count: 1 },
      }),
    ).toEqual({ ask: true, tries: { word: "1>0", count: 2 } });
    expect(
      workbenchBackAsk({
        looking: null,
        loaded: 0,
        shown: 1,
        now: 5000,
        askedAt: 1000,
        tries: { word: "1>0", count: WORKBENCH_BACK_TRIES },
      }),
    ).toEqual({ ask: false, tries: { word: "1>0", count: 5 } });
    expect(
      workbenchBackAsk({
        looking: null,
        loaded: 0,
        shown: 1,
        now: 5000,
        askedAt: 1000,
        tries: { word: "1>0", count: 5 },
        force: true,
      }),
    ).toEqual({ ask: true, tries: { word: "1>0", count: 6 } });
    expect(
      workbenchBackAsk({
        looking: null,
        loaded: 0,
        shown: 2,
        now: 5000,
        askedAt: 1000,
        tries: { word: "1>0", count: 5 },
      }),
    ).toEqual({ ask: true, tries: { word: "2>0", count: 1 } });
    expect(
      workbenchBackAsk({
        looking: null,
        loaded: 0,
        shown: 2,
        now: 100,
        askedAt: 1000,
        tries: { word: "1>0", count: 5 },
      }),
    ).toEqual({ ask: false, tries: { word: "2>0", count: 0 } });
    expect(workbenchBackAsk({ looking: null, loaded: 0, shown: 1, now: 100, tries: null as never })).toEqual({
      ask: true,
      tries: { word: "1>0", count: 1 },
    });
  });

  it("names setlists and counts their used presets", () => {
    expect(workbenchSetlistName(["Alpha", "Beta"], 1)).toBe("Beta");
    expect(workbenchSetlistName([" Alpha "], 0)).toBe("Alpha");
    expect(workbenchSetlistName(["  "], 0)).toBe("Setlist 1");
    expect(workbenchSetlistName(null, 2)).toBe("Setlist 3");
    expect(workbenchSetlistName([42], 0)).toBe("Setlist 1");
    expect(workbenchSetlistName("names", 0)).toBe("Setlist 1");
    expect(workbenchSetlistName(["Alpha"], "0")).toBe("Alpha");
    expect(workbenchSetlistName(["Alpha"], "x")).toBe("");
    expect(workbenchSetlistName(["Alpha"], 1.5)).toBe("");
    expect(workbenchSetlistCount(null)).toBe("");
    expect(workbenchSetlistCount([])).toBe("");
    expect(workbenchSetlistCount(["New Preset", "  new preset  "])).toBe("empty");
    expect(workbenchSetlistCount(["Lead", "New Preset", null, ""])).toBe("3");
    expect(workbenchSetlistCount(["Lead", "New Preset", "  new preset "])).toBe("1");
    expect(workbenchSetlistCount(["A", "B"])).toBe("2");
  });
});

void chainIndex;
void historyIndex;
