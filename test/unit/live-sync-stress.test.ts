import { describe, expect, it } from "vitest";

import { blockValues, decode, encode, grid } from "../../src/domain/backend/helix/helixBlob";
import { LiveSessionService } from "../../src/domain/backend/live";
import type { LiveSessionOptions } from "../../src/domain/backend/live";
import { parameterNotice } from "./fixtures/helixNotifications";
import { FakeScheduler } from "./fixtures/fakeScheduler";
import { FakeLiveEditor, liveCatalog, liveDefaults, liveSymbolEntries } from "./fixtures/liveSessionFixture";

function makeSession(editor: FakeLiveEditor, scheduler: FakeScheduler): LiveSessionService {
  return new LiveSessionService(liveCatalog(), {
    editor,
    symbolEntries: liveSymbolEntries(),
    defaults: liveDefaults(),
    scheduler,
  } as LiveSessionOptions);
}

function ask(session: LiveSessionService, request: unknown): void {
  const answer = session.handle(request);
  if (!Array.isArray(answer)) throw new Error("the live session answered asynchronously");
}

function unitValue(editor: FakeLiveEditor, index: number): boolean | number {
  const { sections } = decode(editor.blob);
  const value = blockValues(grid(sections, 0)[1] as never)[index];
  return typeof value === "boolean" || typeof value === "number" ? value : 0;
}

function setUnitValue(editor: FakeLiveEditor, index: number, value: number): void {
  const decoded = decode(editor.blob);
  blockValues(grid(decoded.sections, 0)[1] as never)[index] = value;
  editor.blob = encode(decoded.magic, decoded.sections, editor.blob);
  editor.modified = true;
}

describe("live two-way sync stress", () => {
  it("converges after 500 editor changes and 50 interleaved unit changes without reloads", () => {
    const editor = new FakeLiveEditor();
    const scheduler = new FakeScheduler();
    const session = makeSession(editor, scheduler);
    ask(session, { name: "select", value: { dsp: 0, id: "block0" } });
    let unitChanges = 0;

    for (let change = 0; change < 500; change += 1) {
      if (change % 10 === 0) {
        const value = 0.11 + ((change / 10) % 10) * 0.01;
        setUnitValue(editor, 1, value);
        editor.notifications.push(parameterNotice(1, 1, value));
        const undo = session.undoBlobs.length;
        session.pollUnitNotifications();
        expect(session.undoBlobs).toHaveLength(undo);
        unitChanges += 1;
      }

      const index = Math.floor(change / 20) % 2;
      const key = index === 0 ? "Drive" : "Bass";
      const value = ((change * 13) % 100) / 100;
      const phase = change % 20 === 0 ? "begin" : change % 20 === 19 ? "end" : "move";
      ask(session, { name: "set", value: { dsp: 0, id: "block0", key, value, phase } });
      scheduler.flush();
      expect(editor.fullWrites).toBe(0);

      if (change % 50 === 3) {
        setUnitValue(editor, index, 0.137);
        editor.notifications.push(parameterNotice(1, index, 0.137));
        session.pollUnitNotifications();
        const writes = editor.controlWrites.length;
        scheduler.flush();
        expect(editor.controlWrites).toHaveLength(writes);
        expect(session.state.values[key]).toBeCloseTo(0.137);
        continue;
      }

      editor.notifications.push(parameterNotice(1, index, unitValue(editor, index)));
      const undo = session.undoBlobs.length;
      session.pollUnitNotifications();
      expect(session.undoBlobs).toHaveLength(undo);
    }

    expect(unitChanges).toBe(50);
    expect(session.undoBlobs).toHaveLength(25);
    expect(editor.fullWrites).toBe(0);
    expect(editor.controlWrites.length).toBeGreaterThanOrEqual(500);
    expect(session.state.values.Drive).toBeCloseTo(unitValue(editor, 0) as number, 5);
    expect(session.state.values.Bass).toBeCloseTo(unitValue(editor, 1) as number, 5);
    expect(scheduler.pendingCount).toBe(0);
  });
});
