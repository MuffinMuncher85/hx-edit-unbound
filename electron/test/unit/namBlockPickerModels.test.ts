import { describe, expect, it } from "vitest";

import { FirmwareBlockService } from "../../src/main/services/floor/FirmwareBlockService";
import { LiveSessionService } from "../../src/domain/backend/live";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import type { SessionCatalog } from "../../src/domain/backend/session/types";
import { usbMap } from "../../src/domain/backend/usb/types";
import { FakeLiveEditor, liveCatalog, liveDefaults, liveSymbolEntries } from "./fixtures/liveSessionFixture";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

const ALL_NAM = [
  "HD2_AmpNAMLite",
  "HD2_AmpNAMPedal",
  "HD2_AmpNAMLite16",
  "HD2_AmpNAMLite14",
  "HD2_AmpNAMA2Full",
  "HD2_AmpNAMEngine",
] as const;

function catalog(): SessionCatalog {
  const value = liveCatalog();
  value.nam = [...ALL_NAM];
  return value;
}

function symbols() {
  const table = liveSymbolEntries();
  for (const [index, symbol] of [
    [380, "HD2_AmpNAMLite"],
    [768, "HD2_AmpNAMPedal"],
    [516, "HD2_AmpNAMLite16"],
    [572, "HD2_AmpNAMLite14"],
    [383, "HD2_AmpNAMA2Full"],
    [517, "HD2_AmpNAMEngine"],
  ] as const)
    table[index] = { symbol, parameters: ["Slot"] };
  return table;
}

class AllNamEditor extends FakeLiveEditor {
  override info() {
    return usbMap([
      ["fmt", 1],
      [
        "blocks",
        [
          [380, 3600],
          [768, 750],
          [516, 2800],
          [572, 2600],
          [383, 100],
          [517, 7500],
        ],
      ],
      ["feat", []],
      ["ver", 1],
    ]);
  }
}

function session(): LiveSessionService {
  return new LiveSessionService(catalog(), {
    editor: new AllNamEditor(),
    symbolEntries: symbols(),
    defaults: liveDefaults(),
  });
}

function ask(sessionValue: LiveSessionService, request: unknown): ServerMessage[] {
  const answer = sessionValue.handle(request);
  if (!Array.isArray(answer)) throw new Error("the live session answered asynchronously");
  return answer;
}

function block(sessionValue: LiveSessionService, id: string, dsp = 0) {
  return sessionValue.state.blocks.find((item) => item.id === id && item.dsp === dsp);
}

describe("NAM block picker and live placement", () => {
  it("offers every firmware block with its reported cost", () => {
    const service = new FirmwareBlockService(() => profileState("all-kinds-store"));
    expect(service.application("original")).toMatchObject({
      symbol: "HD2_AmpNAMLite",
      load: 36,
      blockName: "NAM A2 Lite",
    });
    expect(service.application("pedal")).toMatchObject({ symbol: "HD2_AmpNAMPedal", load: 7.5 });
    expect(service.application("light16")).toMatchObject({ symbol: "HD2_AmpNAMLite16", load: 28 });
    expect(service.application("light14")).toMatchObject({ symbol: "HD2_AmpNAMLite14", load: 25.75 });
    expect(service.application("full")).toMatchObject({ symbol: "HD2_AmpNAMA2Full", load: 1 });
  });

  it("adds the Full, Lite 16 and Lite 14 block types and refuses an illegal neighbour", () => {
    const live = session();
    const full = ask(live, { name: "add", value: { dsp: 0, lane: 0, place: 4, symbol: "HD2_AmpNAMA2Full" } });
    expect(full[0]?.type).toBe("state");
    expect(block(live, "block4")?.model).toBe("HD2_AmpNAMA2Full");
    const lite = ask(live, { name: "add", value: { dsp: 0, lane: 0, place: 5, symbol: "HD2_AmpNAMLite16" } });
    expect(lite[0]?.type).toBe("state");
    expect(block(live, "block5")?.model).toBe("HD2_AmpNAMLite16");
    const pedal = ask(live, { name: "add", value: { dsp: 0, lane: 0, place: 6, symbol: "HD2_AmpNAMPedal" } });
    expect(pedal[0]?.type).toBe("notice");
    expect(block(live, "block6")).toBeUndefined();
  });

  it("adds Pedal in a free place, replaces a NAM block and moves it as a drag would", () => {
    const live = session();
    const added = ask(live, { name: "add", value: { dsp: 0, lane: 0, place: 4, symbol: "HD2_AmpNAMPedal" } });
    expect(added[0]?.type).toBe("state");
    expect(block(live, "block4")?.model).toBe("HD2_AmpNAMPedal");
    const replaced = ask(live, { name: "model", value: { dsp: 0, id: "block0", symbol: "HD2_AmpNAMLite14" } });
    expect(replaced[0]?.type).toBe("state");
    expect(block(live, "block0")?.model).toBe("HD2_AmpNAMLite14");
    const moved = ask(live, { name: "move", value: { dsp: 0, id: "block0", lane: 1, place: 2 } });
    expect(moved[0]?.type).toBe("state");
    expect(block(live, "block10")?.model).toBe("HD2_AmpNAMLite14");
  });

  it("refuses a Full on path 2 without changing the chain", () => {
    const live = session();
    const editor = live.editor as FakeLiveEditor;
    const before = editor.writes.length;
    const refused = ask(live, { name: "add", value: { dsp: 1, lane: 0, place: 4, symbol: "HD2_AmpNAMA2Full" } });
    expect(refused[0]?.type).toBe("notice");
    expect(block(live, "block4", 1)).toBeUndefined();
    expect(editor.writes).toHaveLength(before);
  });
});
