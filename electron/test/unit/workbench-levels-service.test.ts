import { describe, expect, it, vi, type Mock } from "vitest";

import { LevelsService } from "../../src/renderer/workbench/services/LevelsService";
import type { LevelsServiceDeps } from "../../src/renderer/workbench/services/LevelsServiceTypes";
import type { LevelRow } from "../../src/renderer/workbench/services/LevelsTypes";
import type { LevelsViewModel } from "../../src/renderer/workbench/view-models";
import type { WorkbenchViewState } from "../../src/domain/workbench/chain/layout";
import { viewFacts } from "./fixtures/workbenchView";

type HarnessDeps = LevelsServiceDeps & {
  ask: Mock;
  setLevelsView: Mock;
  confirm: Mock;
  toast: Mock;
  setView: Mock;
  libraryRefresh: Mock;
};

const rows: LevelRow[] = [
  { setlist: 0, preset: 1, name: "Clean", snapshot: 0, lufs: -20, level: 0 },
  { setlist: 0, preset: 2, name: "Lead", snapshot: 0, lufs: -14, level: 0 },
];

function harness(
  options: {
    view?: Partial<WorkbenchViewState>;
    confirm?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const { server } = viewFacts({
    preset: { setlist: 0, number: 1, name: "Clean" },
    blocks: [{ dsp: 0, id: "block1", model: "amp", path: 0, position: 0, enabled: true }],
  });
  let view: WorkbenchViewState = { drawer: "", half: "", full: "level", ...(options.view ?? {}) };
  const deps = {
    server,
    view: () => view,
    setLevelsView: vi.fn(),
    ask: vi.fn(),
    confirm: options.confirm ?? vi.fn(async () => true),
    toast: vi.fn(),
    setView: vi.fn(),
    number3: (value: number) => String(value).padStart(3, "0"),
    setlistName: (index: number) => "Set " + index,
    libraryRefresh: vi.fn(),
  } as unknown as HarnessDeps;
  const service = new LevelsService(deps);
  let opened = false;
  const open = (level: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
    if (!opened) {
      service.sync();
      opened = true;
    }
    service.receiveSession("status", { level, text: "", levelPage: true, ...extra });
  };
  return {
    service,
    deps,
    server,
    setView: (next: Partial<WorkbenchViewState>) => {
      view = { drawer: "", half: "", full: "", ...next };
    },
    open,
    lastView: () => {
      return deps.setLevelsView.mock.calls.at(-1)?.[0] as LevelsViewModel | undefined;
    },
  };
}

describe("LevelsService", () => {
  it("confirms leaving only while a job runs", async () => {
    const fresh = harness();
    expect(await fresh.service.confirmLeave()).toBe(true);
    expect(fresh.deps.confirm).not.toHaveBeenCalled();
    const h = harness();
    h.open({ running: "scan" });
    expect(h.service.running()).toBe("scan");
    expect(h.service.session).toBe("open");
    expect(h.service.floor).toMatchObject({ level: { running: "scan" } });
    expect(await h.service.confirmLeave()).toBe(true);
    expect(h.deps.confirm).toHaveBeenCalledWith(
      "Levels is busy. Closing it stops that and puts the presets back as they were.",
      "Close Levels",
    );
    const refusal = harness({ confirm: vi.fn(async () => false) });
    refusal.open({ running: "apply" });
    expect(await refusal.service.confirmLeave()).toBe(false);
    expect(refusal.deps.confirm).toHaveBeenCalledWith(
      "Levels is applying. Closing it stops that and puts the presets back as they were.",
      "Close Levels",
    );
  });

  it("publishes only on the Levels views, with caching and a forced repaint", () => {
    const h = harness();
    h.open({ rows, running: "scan" });
    expect(h.deps.setLevelsView).toHaveBeenCalledTimes(1);
    const view = h.lastView();
    expect(view).toMatchObject({ scope: "current", running: "scan", empty: false });
    h.service.publish();
    expect(h.deps.setLevelsView).toHaveBeenCalledTimes(1);
    h.service.viewChanged();
    expect(h.deps.setLevelsView).toHaveBeenCalledTimes(2);
    h.setView({ full: "library" });
    h.service.publish();
    expect(h.deps.setLevelsView).toHaveBeenCalledTimes(2);
    h.setView({ full: "", half: "level" });
    h.service.publish();
    expect(h.deps.setLevelsView).toHaveBeenCalledTimes(3);
    h.setView({ full: "presets" });
    h.service.publish();
    expect(h.deps.setLevelsView).toHaveBeenCalledTimes(3);
    h.server.catalog = null;
    h.setView({ full: "level" });
    h.service.publish();
    expect(h.deps.setLevelsView).toHaveBeenCalledTimes(3);
  });

  it("merges kept preferences and saves each preference through an ask", () => {
    const h = harness();
    h.open({ rows });
    h.deps.ask.mockClear();
    h.deps.setLevelsView.mockClear();
    h.service.applyPrefs(null);
    expect(h.deps.setLevelsView).not.toHaveBeenCalled();
    h.service.applyPrefs({ target: "custom", custom: -22, metric: "peak", snapshots: "4", signal: "g2" });
    expect(h.deps.ask).not.toHaveBeenCalled();
    expect(h.lastView()).toMatchObject({
      targetValue: "custom",
      custom: "-22",
      customVisible: true,
      metric: "peak",
      snapshots: "4",
      signal: "",
    });
    h.service.applyPrefs({ offsets: { "0:1:Clean:0": { dB: 2 } }, target: "preset:1" });
    h.service.setPref("snapshots", "8");
    expect(h.deps.ask).toHaveBeenLastCalledWith("prefs", {
      levels: expect.objectContaining({
        snapshots: "8",
        target: "preset:1",
        offsets: { "0:1:Clean:0": { dB: 2 } },
      }),
    });
    h.service.applyPrefs({ offsets: "bad" });
    h.service.setPref("metric", "lufs");
    expect(h.deps.ask).toHaveBeenLastCalledWith("prefs", {
      levels: expect.objectContaining({ metric: "lufs", offsets: {} }),
    });
  });

  it("parses a typed custom level and rejects out-of-range values", () => {
    const h = harness();
    const custom = () => (h.deps.ask.mock.calls.at(-1)?.[1] as { levels: { custom: number | null } }).levels.custom;
    h.service.setCustom("−3,5");
    expect(custom()).toBe(-3.5);
    h.service.setCustom("0");
    expect(custom()).toBe(0);
    h.service.setCustom("-60");
    expect(custom()).toBe(-60);
    h.service.setCustom("1");
    expect(custom()).toBeNull();
    h.service.setCustom("-61");
    expect(custom()).toBeNull();
    h.service.setCustom("x");
    expect(custom()).toBeNull();
    h.service.setCustom("");
    expect(custom()).toBeNull();
  });

  it("sets the range and scope and reflects them in the view", () => {
    const h = harness({ view: { full: "level" } });
    h.open({ rows });
    h.service.setScope("range");
    h.service.setRange("from", "2");
    h.service.setRange("to", "8");
    expect(h.lastView()).toMatchObject({
      scope: "range",
      rangeFrom: 2,
      rangeTo: 8,
      rangeHidden: false,
    });
    h.service.setRange("other", "4");
    expect(h.lastView()).toMatchObject({ rangeFrom: 2, rangeTo: 4 });
    h.service.setRange("to", "x");
    expect(Number.isNaN(h.lastView()?.rangeTo)).toBe(true);
    h.service.setScope("current");
    expect(h.lastView()).toMatchObject({ scope: "current", rangeHidden: true });
  });

  it("scans the chosen range through the session", async () => {
    const h = harness();
    h.open({ rows, current: { preset: { preset: 1 } } });
    h.service.setScope("range");
    h.service.setRange("from", "1");
    h.service.setRange("to", "2");
    await h.service.scan();
    expect(h.deps.confirm).toHaveBeenCalledTimes(1);
    expect(h.deps.ask).toHaveBeenCalledWith("levels", {
      do: "levelScan",
      arg: JSON.stringify({ presets: [1, 2], snapshots: "all", signal: null }),
    });
    h.service.cancel();
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "levelCancel" });
    const current = harness();
    current.open({ rows, current: { preset: { preset: 1 } } });
    await current.service.scan();
    expect(current.deps.confirm).not.toHaveBeenCalled();
    expect(current.deps.ask).toHaveBeenLastCalledWith("levels", {
      do: "levelScan",
      arg: JSON.stringify({ presets: [], snapshots: "all", signal: null }),
    });
  });

  it("applies and undoes through the session", async () => {
    const h = harness();
    h.open({ rows, current: { preset: { preset: 1 } }, undo: { presets: [1], saved: true } });
    h.service.applyPrefs({ target: "custom", custom: -18 });
    await h.service.apply();
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", {
      do: "levelApply",
      arg: JSON.stringify({ changes: { 1: { "0": 2 }, 2: { "0": -4 } }, target: { value: -18, metric: "lufs" } }),
    });
    expect(h.deps.confirm).toHaveBeenCalledTimes(1);
    await h.service.undoLast();
    expect(h.deps.confirm).toHaveBeenCalledWith(
      "Put the old output levels back on 001 and save those presets again?",
      "Undo",
    );
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "levelUndo" });
    const unsaved = harness();
    unsaved.open({ rows, undo: { presets: [2] } });
    await unsaved.service.undoLast();
    expect(unsaved.deps.ask).toHaveBeenLastCalledWith("levels", { do: "levelUndo" });
    expect(unsaved.deps.confirm).not.toHaveBeenCalled();
  });

  it("toggles preset skips and applies only the included presets", async () => {
    const h = harness();
    h.open({ rows, current: { preset: { preset: 1 } } });
    h.service.applyPrefs({ target: "custom", custom: -18 });
    h.service.toggleSkip(2);
    await h.service.apply();
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", {
      do: "levelApply",
      arg: JSON.stringify({ changes: { 1: { "0": 2 } }, target: { value: -18, metric: "lufs" } }),
    });
    expect(h.deps.confirm).not.toHaveBeenCalled();
    h.service.toggleSkip(2);
    await h.service.apply();
    expect(h.deps.confirm).toHaveBeenCalledTimes(1);
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", {
      do: "levelApply",
      arg: JSON.stringify({ changes: { 1: { "0": 2 }, 2: { "0": -4 } }, target: { value: -18, metric: "lufs" } }),
    });
  });

  it("records, removes and names the selected guitar", async () => {
    const h = harness({ confirm: vi.fn(async () => "My Strat") });
    h.open({ guitars: [{ id: "g1", name: "Strat" }], rows });
    h.service.applyPrefs({ signal: "g1" });
    h.service.recordCurrent();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.deps.confirm).toHaveBeenCalledWith(expect.stringContaining("Plug your guitar"), "Record", "Strat");
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "levelGuitar", arg: "My Strat" });
    const noGuitar = harness({ confirm: vi.fn(async () => "Fresh") });
    noGuitar.open({ guitars: [], rows });
    noGuitar.service.recordCurrent();
    await Promise.resolve();
    await Promise.resolve();
    expect(noGuitar.deps.confirm.mock.calls[0]?.[2]).toBe("");
  });

  it("removes a guitar after confirmation and clears its preference", async () => {
    const h = harness();
    h.open({ guitars: [{ id: "g1", name: "Strat" }] });
    h.service.applyPrefs({ signal: "g1" });
    await h.service.removeGuitar();
    expect(h.deps.confirm).toHaveBeenCalledWith(
      "Delete the recording “Strat”? Scans cannot use it afterwards. Presets already leveled with it keep their levels.",
      "Delete",
    );
    expect(h.deps.ask).toHaveBeenCalledWith("prefs", { levels: expect.objectContaining({ signal: "" }) });
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "levelGuitarRemove", arg: "g1" });
    const refusal = harness({ confirm: vi.fn(async () => false) });
    refusal.open({ guitars: [{ id: "g1", name: "Strat" }] });
    refusal.service.applyPrefs({ signal: "g1" });
    refusal.deps.ask.mockClear();
    await refusal.service.removeGuitar();
    expect(refusal.deps.ask).not.toHaveBeenCalled();
    const none = harness();
    none.open({ guitars: [] });
    none.deps.ask.mockClear();
    await none.service.removeGuitar();
    expect(none.deps.confirm).not.toHaveBeenCalled();
    expect(none.deps.ask).not.toHaveBeenCalled();
  });

  it("stores per-row offsets clamped to twelve dB and removes a zero offset", () => {
    const h = harness();
    h.open({ rows });
    h.deps.ask.mockClear();
    const key = "0:1:Clean:0";
    h.service.setOffsetFor(key, 2);
    expect(h.deps.ask).toHaveBeenLastCalledWith("prefs", {
      levels: expect.objectContaining({
        offsets: { [key]: { dB: 2, when: expect.any(String) } },
      }),
    });
    h.service.stepOffset(key, -1.5);
    expect(h.deps.ask).toHaveBeenLastCalledWith("prefs", {
      levels: expect.objectContaining({ offsets: { [key]: { dB: 0.5, when: expect.any(String) } } }),
    });
    h.service.setOffsetFor(key, 30);
    expect(
      (h.deps.ask.mock.calls.at(-1)?.[1] as { levels: { offsets: Record<string, { dB: number }> } }).levels.offsets[key]
        ?.dB,
    ).toBe(12);
    h.service.setOffsetFor(key, 0);
    expect(h.deps.ask).toHaveBeenLastCalledWith("prefs", { levels: expect.objectContaining({ offsets: {} }) });
    const before = h.deps.ask.mock.calls.length;
    h.service.setOffsetFor("missing", 2);
    h.service.stepOffset("missing", 1);
    expect(h.deps.ask.mock.calls.length).toBe(before);
  });
});
