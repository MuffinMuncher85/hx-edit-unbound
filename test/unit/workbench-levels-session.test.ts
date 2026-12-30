import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { LevelsSessionService } from "../../src/renderer/workbench/services/LevelsSessionService";
import type { LevelsServiceDeps } from "../../src/renderer/workbench/services/LevelsServiceTypes";
import type { ServerSnapshot } from "../../src/renderer/workbench/services/ServerSnapshotStore";
import type { WorkbenchViewState } from "../../src/domain/workbench/chain/layout";
import { viewFacts } from "./fixtures/workbenchView";

type HarnessDeps = LevelsServiceDeps & {
  ask: Mock;
  confirm: Mock;
  toast: Mock;
  setView: Mock;
  libraryRefresh: Mock;
};

function harness(options: { view?: Partial<WorkbenchViewState>; withNow?: boolean } = {}) {
  const { server } = viewFacts();
  let view: WorkbenchViewState = { drawer: "", half: "", full: "level", ...(options.view ?? {}) };
  let now = 1000;
  const deps = {
    server,
    view: () => view,
    setLevelsView: vi.fn(),
    ask: vi.fn(),
    confirm: vi.fn(async () => true),
    toast: vi.fn(),
    setView: vi.fn(),
    number3: (value: number) => String(value).padStart(3, "0"),
    setlistName: (index: number) => "Set " + index,
    libraryRefresh: vi.fn(),
    ...(options.withNow === false ? {} : { now: () => now }),
  } as unknown as HarnessDeps;
  const publish = vi.fn();
  const service = new LevelsSessionService(deps, publish);
  return {
    service,
    deps,
    server,
    publish,
    setView: (next: Partial<WorkbenchViewState>) => {
      view = { drawer: "", half: "", full: "", ...next };
    },
    setNow: (value: number) => {
      now = value;
    },
  };
}

describe("LevelsSessionService", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens the shared session for the Levels and library views and closes it when neither is shown", () => {
    const h = harness();
    h.service.sync();
    expect(h.service.session).toBe("asking");
    expect(h.deps.ask).toHaveBeenCalledWith("levels", { do: "open", page: "level" });
    h.service.sync();
    expect(h.deps.ask).toHaveBeenCalledTimes(1);
    h.setView({ full: "library" });
    h.service.sync();
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "open", page: "library" });
    expect(h.deps.libraryRefresh).toHaveBeenCalledTimes(1);
    h.setView({ full: "", half: "level" });
    h.service.sync();
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "open", page: "level" });
    h.setView({ full: "presets" });
    h.service.sync();
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "close" });
    expect(h.service.session).toBe("");
    expect(h.service.leveling).toBeNull();
    expect(h.service.floor).toBeNull();
    expect(h.service.text).toBe("");
  });

  it("does not open while the page is hidden but still closes an open session", () => {
    const h = harness();
    h.server.visible = false;
    h.service.sync();
    expect(h.deps.ask).not.toHaveBeenCalled();
    h.server.visible = true;
    h.service.sync();
    expect(h.service.session).toBe("asking");
    h.server.visible = false;
    h.setView({ full: "presets" });
    h.service.sync();
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "close" });
    expect(h.service.session).toBe("");
  });

  it("adopts the status, leveling state and status line from the session", () => {
    const h = harness();
    h.service.sync();
    const leveling = { running: "scan", rows: [], guitars: [{ id: "g1", name: "Strat" }] };
    h.service.receive("status", { levelPage: true, text: "Scanning", level: leveling, busy: true });
    expect(h.service.session).toBe("open");
    expect(h.service.leveling).toBe(leveling);
    expect(h.service.text).toBe("Scanning");
    expect(h.service.busy).toBe(true);
    expect(h.service.running()).toBe("scan");
    expect(h.service.floor).toEqual({ levelPage: true, text: "", level: leveling, busy: true });
    expect(h.publish).toHaveBeenCalledTimes(1);
    expect(h.deps.libraryRefresh).toHaveBeenCalledTimes(1);
    h.service.receive("status", { levelPage: false, text: "Saved", level: null, busy: false });
    expect(h.service.leveling).toBe(leveling);
    expect(h.service.text).toBe("");
    expect(h.service.floor).toEqual({ levelPage: false, text: "Saved", level: null, busy: false });
    expect(h.service.busy).toBe(false);
    h.service.receive("status", { levelPage: false, text: "Saved" });
    expect(h.service.floor?.text).toBe("Saved");
    expect(h.publish).toHaveBeenCalledTimes(3);
    expect(h.service.floor).toEqual({ levelPage: false, text: "Saved" });
    const replacement = { running: "apply" };
    h.service.receive("status", { text: "Applying", level: replacement });
    expect(h.service.leveling).toBe(replacement);
    expect(h.service.running()).toBe("apply");
    expect(h.service.text).toBe("Applying");
    expect(h.deps.libraryRefresh).toHaveBeenCalledTimes(4);
  });

  it("uses the session page when the status does not say which page it is for", () => {
    const h = harness({ view: { full: "library" } });
    h.service.sync();
    h.service.receive("status", { text: "Reading the library", level: { running: "scan" } });
    expect(h.service.floor?.text).toBe("Reading the library");
    expect(h.service.text).toBe("");
    expect(h.service.busy).toBe(false);
    expect(h.deps.libraryRefresh).toHaveBeenCalledTimes(2);
    h.service.receive("status", {});
    expect(h.service.floor).toEqual({ text: "" });
  });

  it("ignores status before a session exists and other message kinds", () => {
    const h = harness();
    h.service.receive("status", { text: "ignored" });
    expect(h.publish).not.toHaveBeenCalled();
    expect(h.service.session).toBe("");
    h.service.receive("other", {});
    expect(h.publish).not.toHaveBeenCalled();
    h.deps.ask.mockClear();
    h.service.receive("closed", {});
    expect(h.deps.ask).not.toHaveBeenCalled();
  });

  it("reopens a session that closes while it is still being asked for", () => {
    const h = harness();
    h.service.sync();
    h.service.receive("closed", {});
    expect(h.deps.ask).toHaveBeenCalledTimes(2);
    expect(h.deps.ask).toHaveBeenLastCalledWith("levels", { do: "open", page: "level" });
    expect(h.service.session).toBe("asking");
    const library = harness({ view: { full: "library" } });
    library.service.sync();
    library.service.receive("closed", {});
    expect(library.deps.ask).toHaveBeenCalledTimes(2);
    expect(library.deps.libraryRefresh).toHaveBeenCalledTimes(2);
    expect(library.service.session).toBe("asking");
  });

  it("closes or retries the library session and handles a late close", () => {
    const h = harness({ view: { full: "library" } });
    h.service.sync();
    h.service.receive("status", { text: "Ready" });
    h.deps.ask.mockClear();
    h.deps.libraryRefresh.mockClear();
    h.service.receive("closed", {});
    expect(h.deps.ask).not.toHaveBeenCalled();
    expect(h.deps.libraryRefresh).toHaveBeenCalledTimes(1);
    expect(h.service.session).toBe("");
    const late = harness({ view: { full: "library" } });
    late.service.sync();
    late.setNow(6000);
    late.deps.libraryRefresh.mockClear();
    late.service.receive("closed", {});
    expect(late.deps.ask).toHaveBeenCalledTimes(1);
    expect(late.deps.libraryRefresh).toHaveBeenCalledTimes(1);
    expect(late.service.session).toBe("");
  });

  it("toasts and closes the Levels view after a late or established close", () => {
    const h = harness();
    h.service.sync();
    h.service.receive("status", { text: "Scanning" });
    h.deps.ask.mockClear();
    h.service.receive("closed", {});
    expect(h.deps.toast).toHaveBeenCalledWith("Levels closed: Scanning");
    expect(h.deps.setView).toHaveBeenCalledWith("close", "level");
    expect(h.service.leveling).toBeNull();
    expect(h.service.floor).toBeNull();
    expect(h.deps.ask).not.toHaveBeenCalled();
    const late = harness();
    late.service.sync();
    late.setNow(6000);
    late.service.receive("closed", {});
    expect(late.deps.toast).not.toHaveBeenCalled();
    expect(late.deps.setView).toHaveBeenCalledWith("close", "level");
    expect(late.deps.ask).toHaveBeenCalledTimes(1);
    expect(late.service.session).toBe("");
  });

  it("leaves the session alone when the close arrives after leaving both views", () => {
    const h = harness();
    h.service.sync();
    h.setView({ full: "presets" });
    h.service.receive("closed", {});
    expect(h.deps.toast).not.toHaveBeenCalled();
    expect(h.deps.setView).not.toHaveBeenCalled();
    expect(h.service.session).toBe("");
    expect(h.service.leveling).toBeNull();
    const open = harness();
    open.service.sync();
    open.service.receive("status", { text: "" });
    open.deps.setView.mockClear();
    open.deps.toast.mockClear();
    open.service.receive("closed", {});
    expect(open.deps.toast).not.toHaveBeenCalled();
    expect(open.deps.setView).toHaveBeenCalledWith("close", "level");
  });

  it("falls back to the wall clock when no clock is injected", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const h = harness({ withNow: false });
    h.service.sync();
    h.service.receive("closed", {});
    expect(h.service.session).toBe("asking");
    expect(h.deps.ask).toHaveBeenCalledTimes(2);
  });
});

void (null as unknown as ServerSnapshot);
