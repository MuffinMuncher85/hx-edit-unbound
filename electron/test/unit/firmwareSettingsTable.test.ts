import { describe, expect, it } from "vitest";

import { capabilitiesFromFloorIdentity } from "../../src/domain/backend/firmware/capabilities";
import {
  readSettingsTable,
  settingValue,
  settingsReadingFromTable,
  shownSettings,
  supportsPresetMetronome,
  withSettingValue,
  type UnboundSettingsTable,
} from "../../src/domain/backend/firmware/settingsTable";
import { CMD_READ_SETTING, CMD_WRITE_SETTING, K_VALUE } from "../../src/domain/backend/usb/constants";
import { usbMap } from "../../src/domain/backend/usb/types";
import { LiveFloorSettingsPort } from "../../src/main/services/floor/LiveFloorSettingsPort";
import { FirmwareWorkerHost, answerFirmwareAsk } from "../../src/main/workers/FirmwareWorkerHost";
import fixture from "../fixtures/floor-firmware/settings-table-format-1.json";

const EMPTY_WORD = (0xa << 27) >>> 0;

/** Returns the captured format-1 table bytes. */
function bytes(): Uint8Array {
  const hex = fixture.setHex;
  return Uint8Array.from({ length: hex.length / 2 }, (_, index) =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16),
  );
}

/** Returns the captured table after asserting that its format decoded. */
function table(): UnboundSettingsTable {
  const decoded = readSettingsTable(bytes());
  if (decoded.state !== "valid") throw new Error("settings table fixture is invalid");
  return decoded.table;
}

describe("Unbound settings table", () => {
  it("decodes the connected build's format-1 table with pages, choices and defaults", () => {
    const decoded = readSettingsTable(bytes());
    expect(decoded.state).toBe("valid");
    if (decoded.state !== "valid") return;
    expect(decoded.format).toBe(1);
    expect(decoded.table.settings.size).toBe(30);
    expect(shownSettings(decoded.table)).toHaveLength(28);
    expect(decoded.table.pages).toHaveLength(11);
    expect(decoded.table.settings.get(0xcc)).toMatchObject({
      name: "DSP Meter Blocks",
      word: 58,
      lsb: 0,
      width: 1,
      choices: ["On", "Off"],
      default: 1,
    });
    expect(decoded.table.settings.get(0xe8)).toMatchObject({
      name: "Model Names",
      word: 62,
      choices: ["Default", "Real"],
      default: 0,
    });
    expect(supportsPresetMetronome(decoded.table)).toBe(false);
  });

  it("reads and edits one pack-word field while preserving the rest of the word", () => {
    const settings = table();
    const blocks = settings.settings.get(0xcc)!;
    const paths = settings.settings.get(0xcd)!;
    expect(settingValue(blocks, EMPTY_WORD)).toBe(1);
    const blocksOff = withSettingValue(blocks, EMPTY_WORD, 0)!;
    expect(settingValue(blocks, blocksOff)).toBe(0);
    const pathsNumbers = withSettingValue(paths, blocksOff, 2)!;
    expect(settingValue(blocks, pathsNumbers)).toBe(0);
    expect(settingValue(paths, pathsNumbers)).toBe(2);
    expect(settingValue(blocks, 0)).toBe(1);
    expect(withSettingValue(blocks, EMPTY_WORD, 9)).toBeNull();
  });

  it("builds current rows with Floor-supplied labels and original choice values", () => {
    const settings = table();
    const modelNames = settings.settings.get(0xe8)!;
    const reading = settingsReadingFromTable(
      "connection-1",
      "2026-12-31T00:00:00.000Z",
      settings,
      new Map([
        [58, EMPTY_WORD],
        [59, EMPTY_WORD],
        [62, withSettingValue(modelNames, EMPTY_WORD, 1)!],
      ]),
    );
    expect(reading.status).toBe("current");
    const rows = reading.groups.flatMap((group) => group.rows);
    expect(rows).toHaveLength(28);
    expect(rows.find((row) => row.identifier === "0xE8")).toMatchObject({
      label: "Model Names",
      displayValue: "Real",
      rawValue: 1,
      defaultValue: 0,
      changed: true,
      choices: [0, 1],
      choiceLabels: ["Default", "Real"],
      page: "Model Names",
      group: "Unbound",
    });
    expect(reading.groups.find((group) => group.title === "Unbound")?.pages).toContain("Metronome");
  });

  it("marks a newer settings table without trying to interpret its rows", () => {
    expect(readSettingsTable(Uint8Array.from([2]))).toEqual({ state: "newer", format: 2 });
    expect(readSettingsTable(Uint8Array.from([1, 0]))).toEqual({ state: "invalid", format: 1 });
  });

  it("uses the raw identify Map's set bytes when building capabilities", () => {
    const identity = new Map<unknown, unknown>([
      ["fmt", 1],
      ["blocks", [[380, 3250]]],
      ["store", { fmt: 2, kinds: [1, 2, 3] }],
      ["set", bytes()],
    ]);
    const state = capabilitiesFromFloorIdentity(identity, {
      connectionId: "c1",
      floorModel: "helix-floor",
      capturedAt: "2026-12-31T00:00:00.000Z",
    });
    expect(state.status).toBe("current");
    if (state.status !== "current") return;
    expect(state.capabilities.settingsTable).toEqual({ state: "valid", format: 1 });
    expect(state.capabilities.metronome).toBe(false);
  });
});

/** Builds a fake live session whose editor channel answers commands 24 and 25 in memory. */
function fakeLiveSession(words: Map<number, number>) {
  const writes: [number, number][] = [];
  const editor = {
    /** Returns the captured identify answer, as the real editor Map does. */
    info: () =>
      new Map<unknown, unknown>([
        ["fmt", 1],
        ["blocks", [[380, 3250]]],
        ["store", { fmt: 2, kinds: [1, 2, 3] }],
        ["set", bytes()],
      ]),
    /** Answers commands 24 and 25 from the in-memory pack-word table. */
    editor: {
      request(command: number, params?: unknown) {
        const map = params as Map<number, unknown>;
        const id = Number(map.get(118));
        if (command === CMD_READ_SETTING) return usbMap([[K_VALUE, words.get(id) ?? null]]);
        if (command === CMD_WRITE_SETTING) {
          words.set(id, Number(map.get(119)));
          writes.push([id, Number(map.get(119))]);
          return null;
        }
        throw new Error("unexpected command " + command);
      },
    },
  };
  const session = { editor, syncEpoch: "live-test" } as unknown as ConstructorParameters<
    typeof LiveFloorSettingsPort
  >[0];
  return { session, writes };
}

describe("live settings port", () => {
  it("reads the three shared pack words and reports unavailable on a bad table", async () => {
    const words = new Map([
      [58, EMPTY_WORD],
      [59, EMPTY_WORD],
      [62, EMPTY_WORD],
    ]);
    const { session } = fakeLiveSession(words);
    const reading = await new LiveFloorSettingsPort(session).read();
    expect(reading.status).toBe("current");
    expect(reading.groups.flatMap((group) => group.rows)).toHaveLength(28);
    expect(reading.groups.flatMap((group) => group.rows).find((row) => row.identifier === "0xE8")?.rawValue).toBe(0);
    const malformedSession = {
      ...session,
      editor: { ...session.editor, info: () => null },
    } as typeof session;
    expect((await new LiveFloorSettingsPort(malformedSession).read()).status).toBe("unavailable");
  });

  it("routes a live settings read to the typed settings reading message", async () => {
    const words = new Map([
      [58, EMPTY_WORD],
      [59, EMPTY_WORD],
      [62, EMPTY_WORD],
    ]);
    const { session } = fakeLiveSession(words);
    const messages = await answerFirmwareAsk(
      session as never,
      { id: 55, method: "settings", params: { action: "read" } },
      new FirmwareWorkerHost(),
    );
    expect(messages.find((message) => message.type === "floorSettingsReading")).toMatchObject({
      type: "floorSettingsReading",
      reading: { status: "current", groups: [{ title: "Unbound" }] },
    });
  });

  it("refuses a stale word and otherwise writes the changed field once", async () => {
    const words = new Map([
      [58, EMPTY_WORD],
      [59, EMPTY_WORD],
      [62, EMPTY_WORD],
    ]);
    const { session, writes } = fakeLiveSession(words);
    const port = new LiveFloorSettingsPort(session);
    const modelNames = table().settings.get(0xe8)!;
    await port.read();
    expect(await port.write("0xE8", 1)).toBe("confirmed");
    expect(writes).toHaveLength(1);
    expect(settingValue(modelNames, writes[0]?.[1])).toBe(1);
    await port.read();
    words.set(62, EMPTY_WORD);
    expect(await port.write("0xE8", 0)).toBe("refused");
    expect(writes).toHaveLength(1);
  });
});
