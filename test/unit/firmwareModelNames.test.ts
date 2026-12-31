import { describe, expect, it } from "vitest";

import { floorModelNameChoice, modelNameChoice } from "../../src/domain/backend/catalog/namCatalog";
import { NamePreferenceService } from "../../src/renderer/workbench/services/NamePreferenceService";
import { createFocusStore } from "../../src/renderer/focus/store/focusStore";
import { profileSettingsReading } from "../fixtures/floor-firmware/FloorSimulator";
import type { SettingsReading } from "../../src/shared/types/floorSettings";

function readingWithNames(value: unknown): SettingsReading {
  const reading = profileSettingsReading("settings-valid");
  const row = reading.groups.flatMap((group) => group.rows).find((item) => item.identifier === "0xE8");
  if (!row) throw new Error("fixture naming row missing");
  row.rawValue = value;
  row.displayValue = value === 1 ? "Real" : "Default";
  return reading;
}

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("Floor-driven Model Names", () => {
  it("maps only a current valid Model Names value to helix/real", () => {
    expect(floorModelNameChoice(readingWithNames(0))).toBe("helix");
    expect(floorModelNameChoice(readingWithNames(1))).toBe("real");
    expect(floorModelNameChoice(readingWithNames("unknown"))).toBeNull();
    expect(floorModelNameChoice(profileSettingsReading("settings-malformed"))).toBeNull();
    expect(modelNameChoice({ realNames: true }, "helix")).toBe("helix");
    expect(modelNameChoice({ realNames: false }, "real")).toBe("real");
    expect(modelNameChoice({ realNames: true }, null)).toBe("real");
  });

  it("uses the latest Floor choice immediately and keeps the last valid one as restart fallback", () => {
    const saved = storage();
    const service = new NamePreferenceService(saved);
    expect(service.observe(readingWithNames(1))).toBe("real");
    expect(service.effective({ realNames: false })).toBe("real");
    expect(service.observe(profileSettingsReading("settings-newer"))).toBe("real");
    expect(service.observe(readingWithNames(0))).toBe("helix");
    expect(service.effective({ realNames: true })).toBe("helix");
    const restarted = new NamePreferenceService(saved);
    expect(restarted.current()).toBe("helix");
  });

  it("carries the Floor choice in the Focus store rather than a local preference", () => {
    const store = createFocusStore({ visible: true });
    expect(store.getState().modelNames).toBeNull();
    store.getState().setModelNames("real");
    expect(store.getState().modelNames).toBe("real");
  });
});
