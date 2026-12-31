import { describe, expect, it, vi } from "vitest";

import {
  applyLevels,
  recordLevelGuitar,
  scanLevels,
  undoLevels,
} from "../../src/renderer/workbench/services/LevelsServiceActions";
import type { LevelsServiceDeps } from "../../src/renderer/workbench/services/LevelsServiceTypes";
import type { LevelingState, LevelPrefs, LevelRow } from "../../src/renderer/workbench/services/LevelsTypes";
import { viewFacts } from "./fixtures/workbenchView";

const prefs: LevelPrefs = {
  metric: "lufs",
  target: "custom",
  custom: -18,
  snapshots: "all",
  signal: "g1",
  offsets: {},
};

const rows: LevelRow[] = [
  { setlist: 0, preset: 1, name: "Clean", snapshot: 0, lufs: -20, level: 0 },
  { setlist: 0, preset: 2, name: "Lead", snapshot: 0, lufs: -14, level: 0 },
];

function harness(confirm = vi.fn(async (_message: string, _label?: string, _input?: unknown) => true as unknown)) {
  const { server } = viewFacts();
  const ask = vi.fn();
  const deps: LevelsServiceDeps = {
    server,
    view: () => ({ drawer: "", half: "", full: "level" }),
    setLevelsView: vi.fn(),
    ask,
    confirm,
    toast: vi.fn(),
    setView: vi.fn(),
    number3: (value) => String(value).padStart(3, "0"),
    setlistName: (index) => "Set " + index,
    libraryRefresh: vi.fn(),
  };
  return { deps, ask, confirm };
}

describe("Levels actions", () => {
  it("confirms a scan of other presets and asks the session for it", async () => {
    const h = harness();
    const skipped = new Set([7]);
    const leveling: LevelingState = { current: { preset: { preset: 1 } }, rows };
    await scanLevels({
      deps: h.deps,
      presets: [1, 2],
      leveling,
      prefs,
      signal: "g1",
      skipped,
    });
    expect(h.confirm).toHaveBeenCalledWith(
      "Scan 2 presets (001 to 002)? Each one is loaded on the Floor in turn, so unsaved changes to the current preset are lost. About 2 to 3½ min. Nothing is changed or saved.",
      "Scan",
    );
    expect(skipped.size).toBe(0);
    expect(h.ask).toHaveBeenCalledWith("levels", {
      do: "levelScan",
      arg: JSON.stringify({ presets: [1, 2], snapshots: "all", signal: "g1" }),
    });
  });

  it("scans the loaded preset without asking and passes numeric snapshots and a null signal", async () => {
    const h = harness();
    await scanLevels({
      deps: h.deps,
      presets: [1],
      leveling: { current: { preset: { preset: 1 } } },
      prefs: { ...prefs, snapshots: "4" },
      signal: "",
      skipped: new Set(),
    });
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.ask).toHaveBeenCalledWith("levels", {
      do: "levelScan",
      arg: JSON.stringify({ presets: [1], snapshots: 4, signal: null }),
    });
  });

  it("stops when the scan confirmation is refused", async () => {
    const confirm = vi.fn(async () => false);
    const h = harness(confirm);
    const skipped = new Set([9]);
    await scanLevels({
      deps: h.deps,
      presets: [1],
      leveling: null,
      prefs,
      signal: "g1",
      skipped,
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(h.ask).not.toHaveBeenCalled();
    expect(skipped.has(9)).toBe(true);
    expect(await (async () => true)()).toBe(true);
    const singular = harness();
    await scanLevels({
      deps: singular.deps,
      presets: [3],
      leveling: { current: { preset: { preset: 1 } } },
      prefs: { ...prefs, snapshots: "1" },
      signal: "g1",
      skipped: new Set(),
    });
    expect(singular.confirm.mock.calls[0]?.[0]).toContain("Scan 1 preset (003 to 003)?");
  });

  it("applies changes to the loaded preset without asking", async () => {
    const h = harness();
    const leveling: LevelingState = { current: { preset: { preset: 1 } }, rows };
    await applyLevels(h.deps, leveling, prefs, new Set([2]));
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.ask).toHaveBeenCalledWith("levels", {
      do: "levelApply",
      arg: JSON.stringify({ changes: { 1: { "0": 2 } }, target: { value: -18, metric: "lufs" } }),
    });
  });

  it("confirms saving other presets and stops on a refusal", async () => {
    const h = harness();
    await applyLevels(h.deps, { current: { preset: { preset: 1 } }, rows }, prefs, new Set());
    expect(h.confirm).toHaveBeenCalledWith(
      "Change the output Level of 2 presets (001, 002) and save each one on the Floor? The old levels are kept, so Undo can put them back.",
      "Apply and save",
    );
    expect(h.ask).toHaveBeenCalledTimes(1);
    const refused = harness(vi.fn(async () => false));
    await applyLevels(refused.deps, { current: { preset: { preset: 1 } }, rows }, prefs, new Set());
    expect(refused.confirm).toHaveBeenCalled();
    expect(refused.ask).not.toHaveBeenCalled();
    const noChanges = harness();
    await applyLevels(noChanges.deps, { current: { preset: { preset: 1 } }, rows: [] }, prefs, new Set());
    expect(noChanges.confirm).not.toHaveBeenCalled();
    expect(noChanges.ask).not.toHaveBeenCalled();
    const skipped = harness(vi.fn(async () => true));
    await applyLevels(skipped.deps, { current: { preset: { preset: 1 } }, rows }, prefs, new Set([1, 2]));
    expect(skipped.ask).not.toHaveBeenCalled();
    const singular = harness();
    await applyLevels(singular.deps, { current: { preset: { preset: 2 } }, rows: [rows[0]!] }, prefs, new Set());
    expect(singular.confirm.mock.calls[0]?.[0]).toContain("Change the output Level of 1 preset (001)");
    expect(singular.ask).toHaveBeenCalledTimes(1);
  });

  it("undoes a saved change only after confirmation", async () => {
    const h = harness();
    await undoLevels(h.deps, undefined);
    expect(h.ask).not.toHaveBeenCalled();
    await undoLevels(h.deps, { presets: [1, 2], saved: true });
    expect(h.confirm).toHaveBeenCalledWith(
      "Put the old output levels back on 001, 002 and save those presets again?",
      "Undo",
    );
    expect(h.ask).toHaveBeenCalledWith("levels", { do: "levelUndo" });
    const refused = harness(vi.fn(async () => false));
    await undoLevels(refused.deps, { presets: [1], saved: true });
    expect(refused.confirm).toHaveBeenCalled();
    expect(refused.ask).not.toHaveBeenCalled();
    const unsaved = harness();
    await undoLevels(unsaved.deps, { presets: [1] });
    expect(unsaved.confirm).not.toHaveBeenCalled();
    expect(unsaved.ask).toHaveBeenCalledWith("levels", { do: "levelUndo" });
  });

  it("records a guitar name after confirmation and slices it to forty characters", async () => {
    const h = harness(vi.fn(async () => "Strat"));
    await recordLevelGuitar(h.deps, "Strat", vi.fn());
    expect(h.confirm).toHaveBeenCalledWith(expect.stringContaining("After a 3-2-1 countdown"), "Record", "Strat");
    expect(h.ask).toHaveBeenCalledWith("levels", { do: "levelGuitar", arg: "Strat" });
    const long = "a".repeat(50);
    const longName = harness(vi.fn(async () => long));
    await recordLevelGuitar(longName.deps, long, vi.fn());
    expect(longName.ask).toHaveBeenCalledWith("levels", { do: "levelGuitar", arg: "a".repeat(40) });
    const empty = harness(vi.fn(async () => "My Strat"));
    const confirmed = vi.fn();
    await recordLevelGuitar(empty.deps, "", confirmed);
    expect(empty.confirm.mock.calls[0]?.[2]).toBe("");
    expect(confirmed).toHaveBeenCalledTimes(1);
    expect(empty.ask).toHaveBeenCalledWith("levels", { do: "levelGuitar", arg: "My Strat" });
    const refused = harness(vi.fn(async () => false));
    const notConfirmed = vi.fn();
    await recordLevelGuitar(refused.deps, "Strat", notConfirmed);
    expect(notConfirmed).not.toHaveBeenCalled();
    expect(refused.ask).not.toHaveBeenCalled();
    const truthy = harness(vi.fn(async () => true));
    const onConfirmed = vi.fn();
    await recordLevelGuitar(truthy.deps, "", onConfirmed);
    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(truthy.ask).toHaveBeenCalledWith("levels", { do: "levelGuitar", arg: "true" });
  });
});
