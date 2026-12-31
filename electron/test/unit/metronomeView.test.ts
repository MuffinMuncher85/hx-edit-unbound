import { describe, expect, it } from "vitest";

import {
  MetronomeService,
  MetronomeView,
  metronomeContextOf,
} from "../../src/renderer/workbench/services/MetronomeService";
import type { MetronomeState } from "../../src/shared/types/metronome";
import type { PresetState } from "../../src/shared/types/preset";

const expected = { presetId: "0:2", loadContext: "epoch:9" };

describe("renderer metronome service", () => {
  it("derives one explicit context from the loaded preset, epoch and revision", () => {
    expect(metronomeContextOf({ blocks: [], preset: { setlist: 0, number: 2 }, epoch: "epoch", revision: 9 })).toEqual(
      expected,
    );
    expect(metronomeContextOf({ blocks: [] } as PresetState)).toBeNull();
  });

  it("sends only context-bound asks and anchors a change to the visible beats/accent", () => {
    const view = new MetronomeView();
    const sent: unknown[] = [];
    const service = new MetronomeService({ ask: (_name, value) => sent.push(value) }, view);
    service.load(expected);
    expect(sent[0]).toMatchObject({ method: "metronome", params: { action: "read", ...expected } });
    const shown: MetronomeState = { ...expected, source: "preset", beats: 4, accent: true, status: "fresh" };
    view.receive({ type: "metronome", state: shown });
    service.change(expected, 6, false);
    expect(sent[1]).toMatchObject({
      method: "metronome",
      params: { action: "change", ...expected, beats: 6, accent: false, expectedValue: "4:true" },
    });
  });

  it("keeps a change outcome and adopts its state only from the message", () => {
    const view = new MetronomeView();
    const state: MetronomeState = { ...expected, source: "preset", beats: 6, accent: false, status: "unsaved" };
    view.begin();
    view.receive({ type: "metronomeChange", outcome: { result: "confirmed", state } });
    expect(view.getSnapshot()).toMatchObject({ state, pending: false, outcome: { result: "confirmed" } });
  });
});
