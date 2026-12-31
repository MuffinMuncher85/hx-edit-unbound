import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  K_BODY,
  blockEnabled,
  blockKind,
  blockModel,
  blockValues,
  decode,
  encode,
  grid,
} from "../../src/domain/backend/helix/helixBlob";
import {
  snapshotEnabled,
  snapshotIndex,
  snapshotNames,
  snapshotTempos,
  snapshotValues,
  tempo,
} from "../../src/domain/backend/helix/helixSnapshots";
import {
  catalogSymbol,
  LiveSessionService,
  symbolTable,
  textKeys,
  modelDefaults,
  symbolEntries,
} from "../../src/domain/backend/live";
import type { LiveSessionOptions } from "../../src/domain/backend/live";
import type { SessionBlock } from "../../src/domain/backend/session/types";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { usbMap } from "../../src/domain/backend/usb/types";
import { bypassNotice, parameterNotice, presetLoadedNotice, unknownNotice } from "./fixtures/helixNotifications";
import { createLiveSyncTrace } from "../../src/domain/backend/live/liveSyncTrace";
import {
  FakeLiveEditor,
  liveCatalog,
  liveDefaults,
  liveEditBuffer,
  liveSymbolEntries,
} from "./fixtures/liveSessionFixture";
import { FakeScheduler } from "./fixtures/fakeScheduler";
import { FakeClock } from "./fixtures/fakeClock";

type TestSession = LiveSessionService & { editor: FakeLiveEditor };

function makeSession(editor = new FakeLiveEditor(), options: Partial<LiveSessionOptions> = {}): TestSession {
  return new LiveSessionService(liveCatalog(), {
    editor,
    symbolEntries: liveSymbolEntries(),
    defaults: liveDefaults(),
    ...options,
  }) as TestSession;
}

function liveBlock(session: LiveSessionService, dsp: number, id: string): SessionBlock {
  const block = session.state.blocks.find((item) => item.dsp === dsp && item.id === id);
  if (!block) throw new Error(`no block ${id}`);
  return block;
}

function messagesType(messages: { type: string }[]): string[] {
  return messages.map((message) => message.type);
}

function ask(session: LiveSessionService, request: unknown): ServerMessage[] {
  const answer = session.handle(request);
  if (!Array.isArray(answer)) throw new Error("the live session answered asynchronously");
  return answer;
}

function lastSections(editor: FakeLiveEditor) {
  return decode(editor.writes[editor.writes.length - 1]!).sections;
}

describe("LiveSessionService state from the unit edit buffer", () => {
  it("builds the page state, snapshots and selection from the blob", () => {
    const session = makeSession();
    const state = session.state;
    expect(state.preset).toEqual({ setlist: 0, number: 0, name: "Test Preset" });
    expect(state.presets).toEqual(["Test Preset", "Second Preset"]);
    expect(state.snapshots).toEqual(Array.from({ length: 8 }, () => "SNAPSHOT 1"));
    expect(state.tempo).toBe(120);
    expect(state.topology).toEqual(["A", "A"]);
    expect(liveBlock(session, 0, "block0").model).toBe("HD2_AmpTest");
    expect(liveBlock(session, 0, "block0").enabled).toBe(true);
    expect(liveBlock(session, 0, "block1").model).toBe("HD2_DelayTransistorTape");
    const delayValues = liveBlock(session, 0, "block1").values!;
    expect(delayValues.Time).toBeCloseTo(0.507, 5);
    expect(delayValues.Feedback).toBeCloseTo(0.2, 5);
    expect(delayValues.WowFlutter).toBeCloseTo(0.36, 5);
    expect(delayValues.Mix).toBeCloseTo(0.23, 5);
    expect(delayValues.Level).toBe(0);
    expect(delayValues.Headroom).toBe(0);
    expect(delayValues["@trails"]).toBe(false);
    expect(liveBlock(session, 0, "block1").stereo).toBe(false);
    expect(liveBlock(session, 0, "inputA").input).toBe(1);
    expect(liveBlock(session, 0, "outputA").output).toBe(1);
    const inputValues = liveBlock(session, 0, "inputA").values!;
    expect(inputValues.noiseGate).toBe(true);
    expect(inputValues.threshold).toBe(-60);
    expect(inputValues.decay).toBeCloseTo(0.1, 5);
    expect(liveBlock(session, 0, "split").model).toBe("HD2_AppDSPFlowSplitY");
    expect(liveBlock(session, 0, "join").model).toBe("HD2_AppDSPFlowJoin");
    expect(state.selected).toEqual({ dsp: 0, id: "block0" });
    expect(state.values.Drive).toBeCloseTo(0.35);
    expect(state.values.Bass).toBeCloseTo(0.44);
    expect(session.editor.heartbeats).toBe(1);
  });

  it("overlays the NAM blocks the identify reply declares", () => {
    const entries = liveSymbolEntries();
    const declared = {
      blocks: [
        [380, 3250],
        [768, 750],
      ],
    };
    const table = symbolTable(entries, declared);
    expect(table[380]?.symbol).toBe("HD2_AmpNAMLite");
    expect(table[768]?.symbol).toBe("HD2_AmpNAMPedal");
    expect(symbolTable(entries, null)[380]?.symbol).toBe("");
    expect(textKeys(new Map<unknown, unknown>([["blocks", [[380, 3250]]]]))).toEqual({ blocks: [[380, 3250]] });
  });

  it("reads the resources helpers from their raw forms", () => {
    expect(symbolEntries([{ symbol: "A", parameters: ["one"] }])).toEqual([{ symbol: "A", parameters: ["one"] }]);
    expect(modelDefaults([{ symbolicID: "A", params: [{ symbolicID: "p", default: true }] }])).toEqual({
      A: { p: true },
    });
  });
});

describe("LiveSessionService core edits", () => {
  it("writes a parameter change to the unit and keeps the rest of the blob", () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    const messages = ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.62 } });
    expect(messagesType(messages as { type: string }[])).toEqual(["state", "dsp"]);
    expect(session.state.values.Drive).toBeCloseTo(0.62);
    expect(editor.writes).toHaveLength(1);
    const sections = lastSections(editor);
    const writtenValues = blockValues(grid(sections, 0)[1] as never);
    expect(writtenValues[0]).toBeCloseTo(0.62);
    expect(writtenValues[1]).toBeCloseTo(0.44);
    expect(blockModel(grid(sections, 0)[1] as never)).toBe(2);
    expect(blockKind(grid(sections, 0)[1] as never)).toBe(17);
    expect(Buffer.from(editor.writes[0]!).equals(Buffer.from(liveEditBuffer()))).toBe(false);
  });

  it("clamps a parameter to its catalog range and requires selection for a set", () => {
    const session = makeSession();
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 9 } });
    expect(session.state.values.Drive).toBe(1);
    const refused = ask(session, { name: "set", value: { dsp: 0, id: "block1", key: "Mix", value: 0.5 } });
    expect((refused[0] as { text: string }).text).toContain("Select the block");
    expect(session.editor.writes).toHaveLength(1);
  });

  it("writes bypass and the trailing switch into the block", () => {
    const session = makeSession();
    ask(session, { name: "select", value: { dsp: 0, id: "block1" } });
    ask(session, { name: "set", value: { dsp: 0, id: "block1", key: "@enabled", value: true } });
    expect(liveBlock(session, 0, "block1").enabled).toBe(true);
    expect(blockEnabled(grid(lastSections(session.editor), 0)[2] as never)).toBe(true);
    ask(session, { name: "set", value: { dsp: 0, id: "block1", key: "@trails", value: true } });
    expect(blockValues(grid(lastSections(session.editor), 0)[2] as never).at(-1)).toBe(true);
  });

  it("replaces a block model with the catalog and definition defaults", () => {
    const session = makeSession();
    const messages = ask(session, {
      name: "model",
      value: { dsp: 0, id: "block0", symbol: "HD2_DelayTransistorTape" },
    });
    expect(messages[0]?.type).toBe("state");
    const block = liveBlock(session, 0, "block0");
    expect(block.model).toBe("HD2_DelayTransistorTape");
    expect(block.stereo).toBe(false);
    const entry = grid(lastSections(session.editor), 0)[1] as never;
    expect(blockModel(entry)).toBe(3);
    expect(blockKind(entry)).toBe(8);
    expect(blockValues(entry)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 11, false, false]);
  });

  it("refuses a model the live session cannot place", () => {
    const session = makeSession();
    const messages = ask(session, { name: "model", value: { dsp: 0, id: "block0", symbol: "HD2_CabTest" } });
    expect(messages[0]?.type).toBe("notice");
    expect(session.editor.writes).toHaveLength(0);
  });

  it("removes a block from the grid", () => {
    const session = makeSession();
    ask(session, { name: "remove", value: { dsp: 0, id: "block1" } });
    expect(session.state.blocks.some((block) => block.dsp === 0 && block.id === "block1")).toBe(false);
    expect(grid(lastSections(session.editor), 0)[2]).toEqual(
      new Map([
        [19, 8],
        [20, null],
      ]),
    );
  });

  it("adds a block to lane B and opens the split and mixer around it", () => {
    const session = makeSession();
    const messages = ask(session, {
      name: "add",
      value: { dsp: 0, lane: 1, place: 3, symbol: "HD2_ReverbPlate" },
    });
    expect(messages[0]?.type).toBe("state");
    expect(session.state.topology).toEqual(["SABJ", "A"]);
    const block = liveBlock(session, 0, "block11");
    expect(block.model).toBe("HD2_ReverbPlate");
    expect(block.path).toBe(1);
    expect(block.position).toBe(3);
    const entry = grid(lastSections(session.editor), 0)[14] as never;
    expect(blockModel(entry)).toBe(5);
    expect(blockValues(entry)).toEqual([0.5, 0.5]);
    expect(liveBlock(session, 0, "split").position).toBe(3);
    expect(liveBlock(session, 0, "join").position).toBe(4);
    const taken = ask(session, { name: "add", value: { dsp: 0, lane: 1, place: 3, symbol: "HD2_ReverbPlate" } });
    expect((taken[0] as { text: string }).text).toContain("taken");
  });

  it("moves a block across lanes and closes an empty lane B", () => {
    const session = makeSession();
    ask(session, { name: "move", value: { dsp: 0, id: "block1", lane: 1, place: 2 } });
    expect(session.state.blocks.some((block) => block.dsp === 0 && block.id === "block10")).toBe(true);
    expect(session.state.blocks.some((block) => block.dsp === 0 && block.id === "block1")).toBe(false);
    const sections = lastSections(session.editor);
    expect(blockModel(grid(sections, 0)[13] as never)).toBe(3);
    expect(grid(sections, 0)[2]).toEqual(
      new Map([
        [19, 8],
        [20, null],
      ]),
    );
    expect(session.state.topology[0]).toBe("SABJ");
    expect(liveBlock(session, 0, "split").position).toBe(2);
    expect(liveBlock(session, 0, "join").position).toBe(3);
  });

  it("writes endpoint route words into their bodies", () => {
    const session = makeSession();
    ask(session, { name: "endpoint", value: { dsp: 0, id: "inputA", value: 0 } });
    expect(liveBlock(session, 0, "inputA").input).toBe(0);
    const inputBody = (grid(lastSections(session.editor), 0)[0] as Map<unknown, unknown>).get(K_BODY) as Map<
      unknown,
      unknown
    >;
    expect(inputBody.get(5)).toBe(0);
    ask(session, { name: "endpoint", value: { dsp: 0, id: "outputA", value: 0 } });
    expect(liveBlock(session, 0, "outputA").output).toBe(0);
    ask(session, { name: "endpoint", value: { dsp: 0, id: "inputB", value: 1 } });
    expect(liveBlock(session, 0, "inputB").input).toBe(1);
    ask(session, { name: "endpoint", value: { dsp: 0, id: "outputB", value: 0 } });
    expect(liveBlock(session, 0, "outputB").output).toBe(0);
    const writes = session.editor.writes.length;
    expect(ask(session, { name: "endpoint", value: { dsp: 0, id: "inputA", value: 9 } })[0]?.type).toBe("notice");
    expect(ask(session, { name: "endpoint", value: { dsp: 0, id: "inputA", value: 0 } })[0]?.type).toBe("state");
    expect(session.editor.writes).toHaveLength(writes);
    expect(ask(session, { name: "endpoint", value: { dsp: 0, id: "block0", value: 0 } })[0]?.type).toBe("notice");
  });

  it("gives lane B its own routing and puts the split and mixer back", () => {
    const session = makeSession();
    expect((ask(session, { name: "route", value: { dsp: 0, id: "split" } })[0] as { text: string }).text).toContain(
      "parallel lane",
    );
    expect(session.editor.writes).toHaveLength(0);
    ask(session, { name: "add", value: { dsp: 0, lane: 1, place: 3, symbol: "HD2_ReverbPlate" } });
    expect(session.state.topology[0]).toBe("SABJ");
    ask(session, { name: "route", value: { dsp: 0, id: "split" } });
    expect(session.state.topology[0]).toBe("ABJ");
    expect(liveBlock(session, 0, "inputB").input).toBe(1);
    ask(session, { name: "route", value: { dsp: 0, id: "inputB" } });
    expect(session.state.topology[0]).toBe("SABJ");
    ask(session, { name: "route", value: { dsp: 0, id: "join" } });
    expect(session.state.topology[0]).toBe("SAB");
    expect(liveBlock(session, 0, "outputB").output).toBe(1);
    ask(session, { name: "route", value: { dsp: 0, id: "outputB" } });
    expect(session.state.topology[0]).toBe("SABJ");
    ask(session, { name: "route", value: { dsp: 0, id: "nope" } });
    expect(ask(session, { name: "route", value: { dsp: 0, id: "nope" } })[0]?.type).toBe("notice");
  });

  it("writes a split model into the split node and moves the split and mixer", () => {
    const session = makeSession();
    expect(ask(session, { name: "splitType", value: { dsp: 0, symbol: "HD2_AppDSPFlowSplitAB" } })[0]?.type).toBe(
      "notice",
    );
    ask(session, { name: "add", value: { dsp: 0, lane: 1, place: 3, symbol: "HD2_ReverbPlate" } });
    const messages = ask(session, { name: "splitType", value: { dsp: 0, symbol: "HD2_AppDSPFlowSplitAB" } });
    expect(messages[0]?.type).toBe("state");
    expect(liveBlock(session, 0, "split").model).toBe("HD2_AppDSPFlowSplitAB");
    expect(liveBlock(session, 0, "split").values).toEqual({ RouteTo: 0.5, bypass: false });
    const node = (grid(lastSections(session.editor), 0)[10] as Map<unknown, unknown>).get(K_BODY) as Map<
      unknown,
      unknown
    >;
    const splitNode = (node.get(15) as Map<unknown, unknown>).get(7) as Map<unknown, unknown>;
    expect((node.get(15) as Map<unknown, unknown>).get(8)).toBe(8);
    expect(splitNode.get(4)).toEqual([0.5, false]);
    ask(session, { name: "moveSplit", value: { dsp: 0, id: "split", place: 2 } });
    expect(liveBlock(session, 0, "split").position).toBe(2);
    ask(session, { name: "moveSplit", value: { dsp: 0, id: "join", place: 8 } });
    expect(liveBlock(session, 0, "join").position).toBe(8);
    const writes = session.editor.writes.length;
    expect(
      (ask(session, { name: "moveSplit", value: { dsp: 0, id: "split", place: 4 } })[0] as { text: string }).text,
    ).toContain("straddle");
    expect(ask(session, { name: "moveSplit", value: { dsp: 0, id: "join", place: 2 } })[0]?.type).toBe("notice");
    expect(ask(session, { name: "moveSplit", value: { dsp: 0, id: "join", place: 9 } })[0]?.type).toBe("notice");
    expect(session.editor.writes).toHaveLength(writes);
  });
});

describe("LiveSessionService history, snapshots, tempo and names", () => {
  it("undoes and redoes whole blobs and reports empty history", () => {
    const session = makeSession();
    const before = session.editor.blob;
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.9 } });
    expect(session.state.values.Drive).toBeCloseTo(0.9);
    const messages = ask(session, { name: "undo" });
    expect(messages[0]?.type).toBe("state");
    expect(Buffer.from(session.editor.writes.at(-1)!).equals(Buffer.from(before))).toBe(true);
    expect(session.state.values.Drive).toBeCloseTo(0.35);
    expect(session.state.redo).toBe(true);
    ask(session, { name: "redo" });
    expect(session.state.values.Drive).toBeCloseTo(0.9);
    expect((ask(session, { name: "redo" })[0] as { text: string }).text.toLowerCase()).toContain("nothing to redo");
    const fresh = makeSession();
    expect((ask(fresh, { name: "undo" })[0] as { text: string }).text.toLowerCase()).toContain("nothing to undo");
  });

  it("writes tempo on the preset and all its snapshots", () => {
    const session = makeSession();
    ask(session, { name: "tempo", value: 132 });
    expect(session.state.tempo).toBe(132);
    expect(tempo(lastSections(session.editor))).toBe(132);
    expect(snapshotTempos(lastSections(session.editor))).toEqual(Array.from({ length: 8 }, () => 132));
    expect((ask(session, { name: "tempo", value: 5 })[0] as { text: string }).text).toContain("between 40 and 250");
  });

  it("recalls a snapshot into the grid and back", () => {
    const session = makeSession();
    expect(session.state.snapshot).toBe(0);
    const messages = ask(session, { name: "snapshot", value: 1 });
    expect(messages[0]?.type).toBe("state");
    expect(session.state.snapshot).toBe(1);
    expect(liveBlock(session, 0, "block0").enabled).toBe(false);
    expect(session.state.values.Drive).toBeCloseTo(0.8);
    expect(snapshotIndex(lastSections(session.editor))).toBe(1);
    expect(blockEnabled(grid(lastSections(session.editor), 0)[1] as never)).toBe(false);
    ask(session, { name: "snapshot", value: 0 });
    expect(session.state.snapshot).toBe(0);
    expect(session.state.values.Drive).toBeCloseTo(0.35);
    expect(ask(session, { name: "snapshot", value: 9 })[0]?.type).toBe("notice");
  });

  it("edits one snapshot value without changing the edit buffer", () => {
    const session = makeSession();
    ask(session, { name: "select", value: { dsp: 0, id: "block0" } });
    const messages = ask(session, {
      name: "snapValue",
      value: { dsp: 0, id: "block0", snapshot: 1, key: "Drive", value: 0.2 },
    });
    expect(messages[0]?.type).toBe("state");
    expect(session.state.values.Drive).toBeCloseTo(0.35);
    expect(session.state.assign?.snapshots?.[1]?.values.Drive).toBeCloseTo(0.2);
    const sections = lastSections(session.editor);
    expect(snapshotValues(sections, 0).get(0)).toBeCloseTo(0.35);
    expect(snapshotValues(sections, 1).get(0)).toBeCloseTo(0.2);
    expect(blockValues(grid(sections, 0)[1] as never)[0]).toBeCloseTo(0.35);
    ask(session, { name: "snapshot", value: 1 });
    expect(session.state.values.Drive).toBeCloseTo(0.2);
    ask(session, {
      name: "snapValue",
      value: { dsp: 0, id: "block0", snapshot: 1, key: "@enabled", value: true },
    });
    expect(liveBlock(session, 0, "block0").enabled).toBe(true);
    ask(session, { name: "select", value: { dsp: 0, id: "block1" } });
    const writes = session.editor.writes.length;
    const refused = ask(session, {
      name: "snapValue",
      value: { dsp: 0, id: "block1", snapshot: 1, key: "Mix", value: 0.5 },
    });
    expect((refused[0] as { text: string }).text).toContain("snapshot");
    expect(session.editor.writes).toHaveLength(writes);
  });

  it("keeps the current snapshot record in step with a normal edit", () => {
    const session = makeSession();
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.62 } });
    expect(snapshotValues(lastSections(session.editor), 0).get(0)).toBeCloseTo(0.62);
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "@enabled", value: false } });
    expect(snapshotEnabled(lastSections(session.editor), 0, 0, 1)).toBe(false);
  });

  it("renames a snapshot in the blob and rejects bad names", () => {
    const session = makeSession();
    const messages = ask(session, { name: "rename", value: { what: "snapshot", index: 1, name: "Lead" } });
    expect(messages[0]?.type).toBe("state");
    expect(session.state.snapshots[1]).toBe("Lead");
    expect(snapshotNames(lastSections(session.editor))[1]).toBe("Lead");
    const writes = session.editor.writes.length;
    for (const name of ["", "Too long name", "Trailing ", "\x7f"]) {
      expect(ask(session, { name: "rename", value: { what: "snapshot", index: 1, name } })[0]?.type).toBe("notice");
    }
    expect(session.editor.writes).toHaveLength(writes);
  });

  it("renames the stored preset through the editor and confirms it", () => {
    const session = makeSession();
    expect(session.state.presetRenameReady).toBe(true);
    expect(session.state.presetRename).toBeNull();
    const answer = ask(session, {
      name: "rename",
      value: { what: "preset", setlist: 0, number: 0, name: "Renamed Lead" },
    });
    expect(answer[0]?.type).toBe("state");
    expect(session.editor.renames).toEqual([[0, 0, "Renamed Lead"]]);
    expect(session.state.preset.name).toBe("Renamed Lead");
    expect(session.state.presets[0]).toBe("Renamed Lead");
    expect(session.state.presetRename?.state).toBe("ok");
    expect(session.currentPreset.name).toBe("Renamed Lead");
    expect(session.editor.writes).toHaveLength(0);
    expect(
      ask(session, {
        name: "rename",
        value: { what: "preset", setlist: 0, number: 1, name: "Too long for the unit" },
      })[0]?.type,
    ).toBe("notice");
  });
});

describe("LiveSessionService presets, status and documents", () => {
  it("loads a preset by setlist and number and lists setlists without loading", () => {
    const session = makeSession();
    expect(session.state.setlists).toEqual({ names: ["PRESETS", "USER 1", "USER 2"], shown: 0 });
    expect(session.state.looking).toBeNull();
    session.editor.otherPresets = ["User 1 A", "User 1 B"];
    const answer = ask(session, { name: "setlist", value: { setlist: 1 } });
    expect(answer[0]?.type).toBe("state");
    expect(session.state.looking).toEqual({ setlist: 1, state: "ok", names: ["User 1 A", "User 1 B"] });
    expect(session.state.setlists?.shown).toBe(1);
    expect(session.currentPreset.setlist).toBe(0);
    ask(session, { name: "preset", value: { setlist: 1, number: 0 } });
    expect(session.currentPreset.setlist).toBe(1);
    expect(session.currentPreset.name).toBe("User 1 A");
    expect(session.state.setlists?.shown).toBe(1);
    expect(session.state.looking).toBeNull();
    ask(session, { name: "setlist", value: { setlist: 0 } });
    expect(session.state.looking?.names).toEqual(["Test Preset", "Second Preset"]);
    ask(session, { name: "setlist", value: { setlist: 1 } });
    expect(session.state.looking).toBeNull();
  });

  it("chooses a preset by number or by its neighbours and refuses bad requests", () => {
    const session = makeSession();
    ask(session, { name: "preset", value: 1 });
    expect(session.editor.loads).toEqual([[0, 1]]);
    expect(session.state.preset.number).toBe(1);
    ask(session, { name: "preset", value: "previous" });
    expect(session.state.preset.number).toBe(0);
    ask(session, { name: "preset", value: "previous" });
    expect(session.state.preset.number).toBe(1);
    ask(session, { name: "preset", value: "next" });
    expect(session.state.preset.number).toBe(0);
    const loads = session.editor.loads.length;
    expect(ask(session, { name: "preset", value: 0 })[0]?.type).toBe("state");
    expect(session.editor.loads).toHaveLength(loads);
    for (const value of ["sideways", true, 200, { number: "x" }, { setlist: 9, number: 0 }]) {
      expect(ask(session, { name: "preset", value })[0]?.type).toBe("notice");
    }
    expect(session.editor.loads).toHaveLength(loads);
  });

  it("saves only after the page confirms and reports load status", () => {
    const session = makeSession();
    for (const value of [undefined, {}, { confirm: false }, "yes"]) {
      const answer = ask(session, { name: "save", value });
      expect((answer[0] as { text: string }).text).toContain("confirmation");
    }
    expect(session.editor.saves).toHaveLength(0);
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.62 } });
    expect(session.currentPreset.modified).toBe(true);
    expect(session.deviceStatus().modified).toBe(true);
    const messages = ask(session, { name: "save", value: { confirm: true } });
    expect(messages[0]?.type).toBe("state");
    expect(session.editor.saves).toEqual([[0, 0, "Test Preset"]]);
    expect(session.currentPreset.modified).toBe(false);
    expect(session.deviceStatus().modified).toBe(false);
    expect(Buffer.from(session.editor.blob).equals(Buffer.from(session.blob))).toBe(true);
  });

  it("reports a refused save and leaves the edit unsaved", () => {
    const session = makeSession();
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.62 } });
    session.editor.savePreset = () => {
      throw new Error("command 0x47 refused");
    };
    const answer = ask(session, { name: "save", value: { confirm: true } });
    expect((answer[0] as { text: string }).text).toContain("did not save");
    expect(session.currentPreset.modified).toBe(true);
  });

  it("keeps a confirmed metronome change unsaved without an undo step until a save", () => {
    const session = makeSession();
    const undos = session.undoBlobs.length;
    session.markMetronomeChanged();
    expect(session.currentPreset.modified).toBe(true);
    expect(session.undoBlobs).toHaveLength(undos);
    expect(session.deviceStatus().modified).toBe(true);
    expect(session.deviceStatus().changed).toBe(false);
    ask(session, { name: "save", value: { confirm: true } });
    expect(session.editor.saves).toEqual([[0, 0, "Test Preset"]]);
    expect(session.currentPreset.modified).toBe(false);
    expect(session.metronomeDirty).toBe(false);
    expect(session.deviceStatus().modified).toBe(false);
  });

  it("does not seed demo captures or IR slots and boots with an empty library", () => {
    const session = makeSession();
    expect(session.state.captures).toEqual([]);
    expect(session.state.irs).toEqual([]);
    expect(session.state.versionCaptures).toEqual([]);
    const boot = session.bootMessages();
    if (!Array.isArray(boot)) throw new Error("the live session booted asynchronously");
    const library = boot.find((message) => message.type === "library") as unknown as {
      library: { rows: unknown[]; problem: unknown };
    };
    expect(library.library.rows).toEqual([]);
    expect(library.library.problem).toBeNull();
    expect(ask(session, { name: "library", value: { do: "gear", id: "demo", value: "amp" } })[0]?.type).toBe("notice");
    expect(session.editor.writes).toHaveLength(0);
  });

  it("names the unit in the device status and follows unit-side changes", () => {
    const session = makeSession();
    expect(session.deviceStatus()).toEqual({
      live: true,
      model: "Helix Floor",
      name: "Test Preset",
      preset: 0,
      setlist: 0,
      modified: false,
      changed: false,
    });
    const other = makeSession(new FakeLiveEditor({ product: 0x9999 }));
    expect(other.deviceStatus().model).toBe("");
    expect(other.deviceStatus().name).toBe("Test Preset");
  });

  it("polls a preset switched on the unit and a knob moved on it", () => {
    const session = makeSession();
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.62 } });
    expect(session.state.undoAt).toBe(1);
    session.editor.number = 1;
    session.editor.name = "Second Preset";
    const switched = session.deviceStatus();
    expect(switched.preset).toBe(1);
    expect(switched.name).toBe("Second Preset");
    expect(switched.changed).toBe(true);
    expect(session.state.preset).toEqual({ setlist: 0, number: 1, name: "Second Preset" });
    expect(session.undoBlobs).toHaveLength(0);
    expect(session.deviceStatus().changed).toBe(false);

    const edited = makeSession();
    const { sections } = decode(edited.editor.blob);
    blockValues(grid(sections, 0)[1] as never)[1] = 0.77;
    edited.editor.blob = encode("l6-helix\0", sections, edited.editor.blob);
    expect(edited.deviceStatus().changed).toBe(true);
    expect(edited.state.values.Bass).toBeCloseTo(0.77);
    expect(edited.state.selected).toEqual({ dsp: 0, id: "block0" });
    expect(edited.deviceStatus().changed).toBe(false);
  });

  it("keeps the picked block selected when adopting a parameter change", () => {
    const session = makeSession();
    ask(session, { name: "select", value: { dsp: 0, id: "block1" } });
    const { sections } = decode(session.editor.blob);
    blockValues(grid(sections, 0)[2] as never)[3] = 0.77;
    session.editor.blob = encode("l6-helix\0", sections, session.editor.blob);
    expect(session.deviceStatus().changed).toBe(true);
    expect(session.state.selected).toEqual({ dsp: 0, id: "block1" });
    expect(session.state.values.Mix).toBeCloseTo(0.77);
  });

  it("keeps the picked block selected across an edit-buffer adoption", () => {
    const session = makeSession();
    ask(session, { name: "select", value: { dsp: 0, id: "block1" } });
    session.adopt(session.editor.editBuffer());
    expect(session.state.selected).toEqual({ dsp: 0, id: "block1" });
  });

  it("selects the first block after the unit loads another preset", () => {
    const session = makeSession();
    ask(session, { name: "select", value: { dsp: 0, id: "block1" } });
    session.editor.number = 1;
    session.editor.name = "Second Preset";
    expect(session.deviceStatus().changed).toBe(true);
    expect(session.state.selected).toEqual({ dsp: 0, id: "block0" });
  });

  it("does not treat an app edit as a unit change and reports an unreachable unit", () => {
    const session = makeSession();
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.62 } });
    expect(session.deviceStatus().changed).toBe(false);
    session.editor.current = () => {
      throw new Error("the unit is not answering");
    };
    expect(session.deviceStatus()).toEqual({ live: false, error: "the unit is not answering" });
  });

  it("closes the editor with the session", () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    session.close();
    expect(editor.closed).toBe(true);
  });

  it("round-trips the live preset JSON document", () => {
    const session = makeSession();
    const selected = { ...session.state.selected! };
    const document = session.presetDocument();
    expect(document.format).toBe("hx-edit-unbound-demo");
    expect(document.blob.length).toBeGreaterThan(0);
    expect(document.preset.name).toBe("Test Preset");
    expect(new Set(document.blocks.map((block) => block.model))).toEqual(
      new Set(["HD2_AmpTest", "HD2_DelayTransistorTape"]),
    );
    expect(document.assignments["0:block0"]).toBeTruthy();
    expect(session.state.selected).toEqual(selected);
    const original = session.state.values.Drive;
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.9 } });
    expect(session.importDocument(document)[0]?.type).toBe("state");
    expect(session.state.values.Drive).toBeCloseTo(Number(original));
    const noBlob = { ...document } as Record<string, unknown>;
    delete noBlob.blob;
    expect(session.importDocument(noBlob)[0]?.type).toBe("notice");
  });

  it("delegates native import/export and library writes through typed ports", async () => {
    const calls: string[] = [];
    const session = makeSession(new FakeLiveEditor(), {
      ports: {
        native: {
          importNative: (data, filename) => {
            calls.push(`import:${filename}:${data.length}`);
            return [{ type: "notice", text: "native import port" }];
          },
          exportNative: (suffix) => {
            calls.push(`export:${suffix}`);
            return ["preset.hlx", new Uint8Array([1, 2, 3])];
          },
        },
        library: {
          handle: (action, value) => {
            calls.push(`library:${action}:${String(value)}`);
            return [{ type: "notice", text: "library port" }];
          },
          importNam: (data, filename) => {
            calls.push(`nam:${filename}:${data.length}`);
            return [{ type: "notice", text: "nam port" }];
          },
        },
      },
    });
    const imported = await session.importNativeData(new Uint8Array([4]), "preset.hlx");
    expect(imported[0]?.type).toBe("notice");
    expect(await session.exportNativeData(".hls")).toEqual(["preset.hlx", new Uint8Array([1, 2, 3])]);
    expect(ask(session, { name: "library", value: { do: "gear" } })[0]?.type).toBe("notice");
    const namPort = session.ports.library?.importNam;
    expect(namPort).toBeDefined();
    expect((await namPort!(new Uint8Array([5]), "capture.nam"))[0]?.type).toBe("notice");
    expect(calls).toEqual([
      "import:preset.hlx:1",
      "export:.hls",
      "library:library:[object Object]",
      "nam:capture.nam:1",
    ]);
    expect(ask(session, { name: "tone" })[0]?.type).toBe("notice");
    expect(ask(session, { name: "floor", value: { do: "refresh" } })[0]?.type).toBe("notice");
    expect(ask(session, { name: "assign" })[0]?.type).toBe("notice");
    const noNative = makeSession();
    expect((await noNative.importNativeData(new Uint8Array(), "preset.hls"))[0]?.type).toBe("notice");
    expect((await noNative.importNativeData(new Uint8Array(), "preset.hlx"))[0]?.type).toBe("notice");
    expect(await noNative.exportNativeData()).toBeNull();
  });

  it("keeps a stereo-suffixed catalog model symbol as itself", () => {
    const session = makeSession();
    const models = liveCatalog().models!;
    session.catalog.models!["HD2_ReverbHxSpringStereo"] = models["HD2_ReverbHxSpring"]!;
    expect(catalogSymbol(session.models, 4)).toEqual({ symbol: "HD2_ReverbHxSpringStereo", stereo: true });
  });

  it("reads a real unit fixture without failing to decode", () => {
    const raw = new Uint8Array(readFileSync(resolve("test/fixtures/hx_proto_preset.bin")));
    const { sections } = decode(raw);
    expect(snapshotNames(sections).length).toBeGreaterThan(0);
    expect(tempo(sections)).toBeGreaterThan(0);
    expect(snapshotEnabled(sections, 0, 0, 0)).not.toBeUndefined();
    expect(snapshotValues(sections, 0).size).toBeGreaterThanOrEqual(0);
  });
});

describe("LiveSessionService per-control live edits", () => {
  it("writes one control for each drag phase without committing the whole preset", () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    ask(session, { name: "select", value: { dsp: 0, id: "block0" } });
    for (const [value, phase] of [
      [0.4, "begin"],
      [0.5, "move"],
      [0.6, "move"],
      [0.7, "end"],
    ] as const) {
      ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value, phase } });
    }
    expect(editor.controlWrites.map((entry) => entry.split(":").at(-1))).toEqual(["0.4", "0.5", "0.6", "0.7"]);
    expect(editor.writes).toHaveLength(editor.controlWrites.length);
    expect(session.state.values.Drive).toBeCloseTo(0.7);
    expect(session.undoBlobs).toHaveLength(1);
    ask(session, { name: "undo" });
    expect(session.state.values.Drive).toBeCloseTo(0.35);
  });

  it("uses the bypass command and keeps a single change as one undo step", () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    const before = editor.writes.length;
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "@enabled", value: false, phase: "single" } });
    expect(editor.controlWrites.at(-1)).toContain("enabled:1:false");
    expect(editor.writes).toHaveLength(before + 1);
    expect(liveBlock(session, 0, "block0").enabled).toBe(false);
    expect(session.undoBlobs).toHaveLength(1);
  });

  it("adopts a unit notification without writing back or adding history", () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    const writes = editor.writes.length;
    const { sections } = decode(editor.blob);
    blockValues(grid(sections, 0)[1] as never)[1] = 0.77;
    editor.blob = encode("l6-helix\0", sections, editor.blob);
    editor.notifications.push(usbMap());
    const messages = session.pollUnitNotifications();
    expect(messages[0]?.type).toBe("state");
    expect(session.state.values.Bass).toBeCloseTo(0.77);
    expect(session.undoBlobs).toHaveLength(0);
    expect(editor.writes).toHaveLength(writes);
  });

  it("does not read the whole buffer from the banner poll while notifications are active", () => {
    const session = makeSession();
    const editor = session.editor;
    session.notificationsActive = true;
    const { sections } = decode(editor.blob);
    blockValues(grid(sections, 0)[1] as never)[1] = 0.77;
    editor.blob = encode("l6-helix\0", sections, editor.blob);
    expect(session.deviceStatus().changed).toBe(false);
    editor.notifications.push(usbMap());
    session.pollUnitNotifications();
    expect(session.state.values.Bass).toBeCloseTo(0.77);
  });
});

describe("LiveSessionService decoded unit notifications", () => {
  it("applies a verified parameter notification directly without a full read or write-back", () => {
    const editor = new FakeLiveEditor();
    const session = makeSession(editor);
    const writes = editor.writes.length;
    editor.notifications.push(parameterNotice(1, 0, 0.74));
    const messages = session.pollUnitNotifications();
    expect(messages[0]?.type).toBe("state");
    expect(session.state.values.Drive).toBeCloseTo(0.74);
    expect(editor.writes).toHaveLength(writes);
  });

  it("applies a verified bypass notification directly", () => {
    const session = makeSession();
    session.editor.notifications.push(bypassNotice(1, false));
    session.pollUnitNotifications();
    expect(liveBlock(session, 0, "block0").enabled).toBe(false);
  });
});

describe("LiveSessionService latest-wins control queue", () => {
  it("coalesces a drag until the scheduler wake and writes only the final value", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "select", value: { dsp: 0, id: "block0" } });
    for (const [value, phase] of [
      [0.4, "begin"],
      [0.5, "move"],
      [0.6, "move"],
      [0.7, "end"],
    ] as const) {
      ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value, phase } });
    }
    expect(editor.controlWrites).toEqual([]);
    expect(session.state.values.Drive).toBeCloseTo(0.7);
    expect(session.undoBlobs).toHaveLength(1);
    expect(scheduler.pendingCount).toBe(1);

    scheduler.flush();

    expect(editor.controlWrites).toEqual(["param:1:0:0.7"]);
    expect(editor.writes).toHaveLength(1);
    expect(session.state.values.Drive).toBeCloseTo(0.7);
    expect(scheduler.pendingCount).toBe(0);
  });

  it("sends one target per scheduler wake so two controls do not block each other", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.5 } });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Bass", value: 0.9 } });
    expect(editor.controlWrites).toEqual([]);

    expect(scheduler.runNext()).toBe(true);
    expect(editor.controlWrites).toHaveLength(1);
    expect(scheduler.runNext()).toBe(true);
    expect(editor.controlWrites).toHaveLength(2);
    expect(editor.controlWrites).toEqual(expect.arrayContaining(["param:1:0:0.5", "param:1:1:0.9"]));
  });

  it("cancels queued work on reload and close without replaying it", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    expect(scheduler.pendingCount).toBe(1);
    session.reload();
    expect(scheduler.pendingCount).toBe(0);
    scheduler.flush();
    expect(editor.controlWrites).toEqual([]);

    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    expect(scheduler.pendingCount).toBe(1);
    session.close();
    expect(scheduler.pendingCount).toBe(0);
    scheduler.flush();
    expect(editor.controlWrites).toEqual([]);
  });

  it("cancels stale control writes before a structural full-buffer action", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    expect(scheduler.pendingCount).toBe(1);

    ask(session, { name: "tempo", value: 130 });

    expect(scheduler.pendingCount).toBe(0);
    scheduler.flush();
    expect(editor.controlWrites).toEqual([]);
    const sections = lastSections(editor);
    expect(tempo(sections)).toBe(130);
    expect(blockValues(grid(sections, 0)[1] as never)[0]).toBeCloseTo(0.8);
  });

  it("closes an open gesture before starting another begin on the same control", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.4, phase: "begin" } });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.5, phase: "begin" } });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.6, phase: "end" } });
    expect(session.undoBlobs).toHaveLength(2);
    scheduler.flush();
    expect(editor.controlWrites).toEqual(["param:1:0:0.6"]);
  });

  it("drops a queued value and gesture when undo runs before the scheduler wake", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    expect(scheduler.pendingCount).toBe(1);

    ask(session, { name: "undo" });

    expect(scheduler.pendingCount).toBe(0);
    scheduler.flush();
    expect(editor.controlWrites).toEqual([]);
    expect(session.state.values.Drive).toBeCloseTo(0.35);
  });

  it("does not add an undo step for a dangling end after the gesture state was cleared", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.4, phase: "begin" } });
    session.reload();
    expect(session.undoBlobs).toHaveLength(0);
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.5, phase: "end" } });
    scheduler.flush();
    expect(session.undoBlobs).toHaveLength(0);
  });

  it("reconciles from unit truth and drops pending work on a visibility catch-up", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler, clock: new FakeClock() });
    session.notificationsActive = true;
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    const { sections } = decode(editor.blob);
    blockValues(grid(sections, 0)[1] as never)[1] = 0.66;
    editor.blob = encode("l6-helix\0", sections, editor.blob);

    const messages = session.reconcileFromUnit();

    expect(messages[0]?.type).toBe("state");
    expect(session.state.values.Drive).toBeCloseTo(0.35);
    expect(session.state.values.Bass).toBeCloseTo(0.66);
    expect(scheduler.pendingCount).toBe(0);
    expect(session.controlSyncState().reconcile.needed).toBe(false);
    expect(session.controlSyncState().health).toBe("events");
  });

  it("marks the live state and traces input, write and notification only when the trace is enabled", () => {
    const lines: string[] = [];
    const trace = createLiveSyncTrace(true, (line) => lines.push(line));
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler, syncTrace: trace });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    scheduler.flush();
    editor.notifications.push(parameterNotice(1, 0, 0.8));
    session.pollUnitNotifications();

    expect(lines.some((line) => line.includes(" input "))).toBe(true);
    expect(lines.some((line) => line.includes(" write "))).toBe(true);
    expect(lines.some((line) => line.includes(" notification "))).toBe(true);
    expect(session.state.liveTrace).toBe(true);
  });
});

describe("LiveSessionService echo FIFO", () => {
  it("consumes an echo without another write, undo entry or state replacement", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.75 } });
    scheduler.flush();
    const writes = editor.controlWrites.length;
    const undo = session.undoBlobs.length;
    editor.notifications.push(parameterNotice(1, 0, 0.75));
    const messages = session.pollUnitNotifications();

    expect(messages).toEqual([]);
    expect(editor.controlWrites).toHaveLength(writes);
    expect(session.undoBlobs).toHaveLength(undo);
    expect(session.state.values.Drive).toBeCloseTo(0.75);
  });

  it("adopts the unit's normalised echo value without another undo step", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    editor.normalizeControl = (value) => (typeof value === "number" ? Math.round(value * 100) / 100 : value);
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.745 } });
    scheduler.flush();
    expect(editor.controlWrites).toEqual(["param:1:0:0.75"]);

    editor.notifications.push(parameterNotice(1, 0, 0.75));
    session.pollUnitNotifications();

    expect(session.state.values.Drive).toBeCloseTo(0.75);
    expect(session.undoBlobs).toHaveLength(1);
  });

  it("keeps a newer local value when an older echo arrives first", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.4, phase: "begin" } });
    scheduler.flush();
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.6, phase: "move" } });
    editor.notifications.push(parameterNotice(1, 0, 0.4));
    expect(session.pollUnitNotifications()).toEqual([]);
    expect(session.state.values.Drive).toBeCloseTo(0.6);

    scheduler.flush();
    expect(editor.controlWrites.at(-1)).toBe("param:1:0:0.6");
  });

  it("lets an unsolicited unit value win and removes older unsent work for that target", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.6 } });
    editor.notifications.push(parameterNotice(1, 0, 0.77));
    const messages = session.pollUnitNotifications();

    expect(messages[0]?.type).toBe("state");
    expect(session.state.values.Drive).toBeCloseTo(0.77);
    scheduler.flush();
    expect(editor.controlWrites).toEqual([]);
  });

  it("reconciles a preset-load notification and an unknown family through unit truth", () => {
    const session = makeSession();
    session.editor.number = 1;
    session.editor.name = "Second Preset";
    session.editor.notifications.push(presetLoadedNotice());
    const loaded = session.pollUnitNotifications();
    expect(loaded[0]?.type).toBe("state");
    expect(session.state.preset).toEqual({ setlist: 0, number: 1, name: "Second Preset" });

    const known = session.state.values.Drive;
    session.editor.notifications.push(unknownNotice());
    session.pollUnitNotifications();
    expect(Number(session.state.values.Drive)).toBeCloseTo(Number(known));
    expect(session.controlSyncState().unsupportedEvents.has(0x7f)).toBe(true);
    expect(session.controlSyncState().reconcile.needed).toBe(false);
  });

  it("reports a refused control once and reconciles to unit truth without retrying", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    editor.refuseControl = true;
    scheduler.flush();

    expect(editor.controlWrites).toEqual([]);
    expect(scheduler.pendingCount).toBe(0);
    expect(session.controlSyncState().health).toBe("degraded");
    expect(session.controlSyncState().reconcile.needed).toBe(true);
    const notices = session.pollMessages();
    expect(notices.some((message) => message.type === "notice" && message.text.includes("refused"))).toBe(true);
    expect(session.pollUnitNotifications()[0]?.type).toBe("state");
    expect(session.state.values.Drive).toBeCloseTo(0.35);
    expect(session.controlSyncState().reconcile.needed).toBe(false);
  });

  it("times out a missing echo once and reconciles instead of retrying the value", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const clock = new FakeClock();
    const session = makeSession(editor, { scheduler, clock });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.75 } });
    scheduler.flush();
    expect(editor.controlWrites).toHaveLength(1);

    clock.advance(0.4);
    session.pollUnitNotifications();

    expect(session.pollMessages().some((message) => message.type === "notice")).toBe(true);
    expect(editor.controlWrites).toHaveLength(1);
    expect(scheduler.pendingCount).toBe(0);
    expect(session.state.values.Drive).toBeCloseTo(0.75);
  });

  it("keeps applying later verified edits after a refusal has been reconciled", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, { scheduler });
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.8 } });
    editor.refuseControl = true;
    scheduler.flush();
    session.pollUnitNotifications();
    expect(session.state.values.Drive).toBeCloseTo(0.35);

    editor.refuseControl = false;
    ask(session, { name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 0.6 } });
    scheduler.flush();
    editor.notifications.push(parameterNotice(1, 0, 0.6));
    session.pollUnitNotifications();
    expect(editor.controlWrites.at(-1)).toBe("param:1:0:0.6");
    expect(session.state.values.Drive).toBeCloseTo(0.6);
  });
});
