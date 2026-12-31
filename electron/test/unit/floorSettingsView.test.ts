import { describe, expect, it } from "vitest";

import { FloorSettingsService, FloorSettingsView } from "../../src/renderer/workbench/services/FloorSettingsService";
import type { SettingsChangeOutcome, SettingsReading } from "../../src/shared/types/floorSettings";
import { profileSettingsReading } from "../fixtures/floor-firmware/FloorSimulator";

function fakeMessages(view: FloorSettingsView) {
  const sent: { name: string; value?: unknown }[] = [];
  return {
    sent,
    bridge: {
      ask: (name: string, value?: unknown) => {
        sent.push({ name, value });
        if (name !== "firmware" || !value || typeof value !== "object") return;
        const request = value as { method?: string; params?: { action?: string } };
        if (request.method !== "settings") return;
        if (request.params?.action === "read") {
          view.receive({ type: "floorSettingsReading", reading: profileSettingsReading("settings-valid") });
        }
      },
    },
  };
}

describe("renderer floor settings service", () => {
  it("loads only by an explicit read and displays the published current reading", () => {
    const view = new FloorSettingsView();
    const { sent, bridge } = fakeMessages(view);
    const service = new FloorSettingsService(bridge, view);
    service.load();
    expect(sent[0]).toMatchObject({ name: "firmware", value: { method: "settings", params: { action: "read" } } });
    expect(view.getSnapshot().reading?.status).toBe("current");
    expect(view.getSnapshot().pending).toBeNull();
    expect(view.getSnapshot().outcome).toBeNull();
  });

  it("sends the observed value with a single explicit row change", () => {
    const view = new FloorSettingsView();
    const { sent, bridge } = fakeMessages(view);
    const service = new FloorSettingsService(bridge, view);
    const row = profileSettingsReading("settings-valid")
      .groups.flatMap((group) => group.rows)
      .find((item) => item.identifier === "auto-impedance");
    if (!row) throw new Error("fixture row missing");
    service.change(row, 4);
    expect(sent[0]).toMatchObject({
      value: {
        method: "settings",
        params: { action: "change", settingId: "auto-impedance", value: 4, expectedValue: 3 },
      },
    });
    expect(view.getSnapshot().pending).toBe("change");
  });

  it("never sends a change for a read-only, missing, unknown, future or invalid row", () => {
    const view = new FloorSettingsView();
    const { sent, bridge } = fakeMessages(view);
    const service = new FloorSettingsService(bridge, view);
    const rows = profileSettingsReading("settings-valid").groups.flatMap((group) => group.rows);
    for (const row of rows.filter((item) =>
      ["read-only", "missing", "unknown", "future", "invalid"].includes(item.permission),
    ))
      service.change(row, "new");
    expect(sent).toHaveLength(0);
  });

  it("shows a concurrent change refusal and adopts the response's fresh reading", () => {
    const view = new FloorSettingsView();
    const reading = profileSettingsReading("settings-valid");
    view.begin("read");
    view.receive({ type: "floorSettingsReading", reading });
    const row = reading.groups[0]?.rows[0];
    if (!row) throw new Error("fixture row missing");
    const refreshed = structuredClone(reading) as SettingsReading;
    if (!refreshed.groups[0]?.rows[0]) throw new Error("fixture row missing");
    refreshed.groups[0].rows[0].rawValue = "changed-elsewhere";
    const outcome: SettingsChangeOutcome = {
      settingId: row.identifier,
      requestedValue: true,
      status: "refused",
      reason: "The value changed on the Floor before the change could be sent.",
      reading: refreshed,
    };
    view.receive({ type: "floorSettingsChange", outcome });
    expect(view.getSnapshot().reading).toBe(refreshed);
    expect(view.getSnapshot().outcome?.status).toBe("refused");
    expect(view.getSnapshot().pending).toBeNull();
  });
});
