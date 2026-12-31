import { describe, expect, it, vi } from "vitest";

import { FloorSettingsService } from "../../src/main/services/floor/FloorSettingsService";
import { FloorSettingsWorker, type FloorSettingsPort } from "../../src/main/services/floor/FloorSettingsWorker";
import type { SettingsReading } from "../../src/shared/types/floorSettings";
import { FloorSimulator } from "../fixtures/floor-firmware/FloorSimulator";

function simulatorPort(simulator: FloorSimulator): FloorSettingsPort {
  return {
    read: async () => simulator.readSettings(),
    write: async (settingId, value) => simulator.writeSetting(settingId, value),
  };
}

describe("Floor settings worker", () => {
  it("reads a current table and marks malformed and newer tables as not current", async () => {
    const current = await new FloorSettingsWorker(simulatorPort(new FloorSimulator("settings-valid"))).read();
    expect(current.status).toBe("confirmed");
    expect(current.reading?.groups.map((group) => group.title)).toEqual(["Preferences", "MIDI/Tempo", "Unbound"]);
    for (const profile of ["settings-malformed", "settings-newer", "no-store"] as const) {
      const result = await new FloorSettingsWorker(simulatorPort(new FloorSimulator(profile))).read();
      expect(result.status).toBe("refused");
      expect(result.reading?.status).not.toBe("current");
    }
  });

  it("reads, writes once and reads back the actual value", async () => {
    const simulator = new FloorSimulator("settings-valid");
    const port = simulatorPort(simulator);
    const write = vi.spyOn(port, "write");
    const result = await new FloorSettingsWorker(port).change({
      action: "change",
      settingId: "tap-tempo-led",
      expectedValue: false,
      value: true,
    });
    expect(result.status).toBe("confirmed");
    expect(result.outcome?.row?.rawValue).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("reports an unchanged value without writing", async () => {
    const port = simulatorPort(new FloorSimulator("settings-valid"));
    const write = vi.spyOn(port, "write");
    const result = await new FloorSettingsWorker(port).change({
      action: "change",
      settingId: "auto-impedance",
      expectedValue: 3,
      value: 3,
    });
    expect(result.status).toBe("unchanged");
    expect(result.outcome?.reason).toBeUndefined();
    expect(result.detail).toBe("This setting already has that value.");
    expect(write).not.toHaveBeenCalled();
  });

  it("refuses a value changed on the Floor and never overwrites it", async () => {
    const simulator = new FloorSimulator("settings-valid");
    const port = simulatorPort(simulator);
    const write = vi.spyOn(port, "write");
    simulator.setSettingOnFloor("auto-impedance", 7);
    const result = await new FloorSettingsWorker(port).change({
      action: "change",
      settingId: "auto-impedance",
      expectedValue: 3,
      value: 4,
    });
    expect(result.status).toBe("refused");
    expect(result.outcome?.reason).toContain("changed on the Floor");
    expect(result.outcome?.row?.rawValue).toBe(7);
    expect(write).not.toHaveBeenCalled();
  });

  it("never writes read-only, unknown, invalid or out-of-range rows", async () => {
    const port = simulatorPort(new FloorSimulator("settings-valid"));
    const write = vi.spyOn(port, "write");
    for (const request of [
      { settingId: "serial-number", expectedValue: "FLOOR-1", value: "HACK" },
      { settingId: "authored-by-nobody", expectedValue: 1, value: 2 },
      { settingId: "auto-impedance", expectedValue: 3, value: 99 },
      { settingId: "tap-tempo-led", expectedValue: false, value: "not-a-choice" },
    ]) {
      const result = await new FloorSettingsWorker(port).change({ action: "change", ...request });
      expect(result.status).toBe("refused");
    }
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps a value unknown when the read-back cannot confirm the write", async () => {
    const reading = new FloorSimulator("settings-valid").readSettings();
    let writes = 0;
    const port: FloorSettingsPort = {
      read: async () => structuredClone(reading),
      write: async () => {
        writes += 1;
        return "unknown";
      },
    };
    const result = await new FloorSettingsWorker(port).change({
      action: "change",
      settingId: "auto-impedance",
      expectedValue: 3,
      value: 4,
    });
    expect(writes).toBe(1);
    expect(result.status).toBe("unknown");
    expect(result.outcome?.reason).toContain("may have reached");
  });

  it("resolves an unknown reply only by a fresh matching read", async () => {
    const simulator = new FloorSimulator("settings-valid");
    simulator.failNextSettingWriteAsUnknown = true;
    const result = await new FloorSettingsWorker(simulatorPort(simulator)).change({
      action: "change",
      settingId: "auto-impedance",
      expectedValue: 3,
      value: 4,
    });
    expect(result.status).toBe("confirmed");
    expect(result.outcome?.reading?.groups.flatMap((group) => group.rows)[0]?.identifier).toBe("tap-tempo-led");
  });

  it("refuses to change a row from a non-current reading", async () => {
    const port = simulatorPort(new FloorSimulator("settings-malformed"));
    const write = vi.spyOn(port, "write");
    const result = await new FloorSettingsWorker(port).change({
      action: "change",
      settingId: "tap-tempo-led",
      expectedValue: false,
      value: true,
    });
    expect(result.status).toBe("refused");
    expect(write).not.toHaveBeenCalled();
  });
});

describe("Floor settings coordinator", () => {
  it("publishes current readings, grouped rows and the change outcome", async () => {
    const messages: string[] = [];
    const service = new FloorSettingsService(simulatorPort(new FloorSimulator("settings-valid")), (message) => {
      messages.push(message.type);
    });
    const read = await service.read();
    const reading = read.reading as SettingsReading;
    expect(reading.groups.every((group) => group.rows.every((row) => row.group === group.title))).toBe(true);
    expect(service.currentReading()?.status).toBe("current");
    await service.change({ action: "change", settingId: "auto-impedance", expectedValue: 3, value: 4 });
    expect(messages).toEqual(["floorSettingsReading", "floorSettingsReading", "floorSettingsChange"]);
  });
});
