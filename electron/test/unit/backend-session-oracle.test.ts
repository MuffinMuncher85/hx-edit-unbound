import { describe, expect, it } from "vitest";
import type { ServerMessage } from "../../src/shared/protocol/messages";

import { DemoSessionService, type DemoContext, type DemoPresetState } from "../../src/domain/backend";
import oracle from "./fixtures/session-demo-oracle.json";
import { sessionCatalog } from "./fixtures/sessionCatalog";

function stateSummary(state: DemoPresetState): Record<string, unknown> {
  return {
    preset: state.preset,
    selected: state.selected,
    values: state.values,
    snapshots: state.snapshots,
    snapshot: state.snapshot,
    tempo: state.tempo,
    topology: state.topology,
    blocks: state.blocks.map((block) => ({
      dsp: block.dsp,
      id: block.id,
      model: block.model,
      position: block.position,
      path: block.path,
      enabled: block.enabled,
      stereo: block.stereo ?? null,
      slot: block.slot ?? null,
    })),
    captures: state.captures.map((capture) => ({
      slot: capture.slot,
      id: capture.id ?? null,
      name: capture.name ?? null,
      gear: capture.gear ?? null,
    })),
    irs: state.irs,
    assign: state.assign ?? null,
    undoAt: state.undoAt,
    redo: state.redo,
  };
}

function summary(session: DemoContext, message: ServerMessage): Record<string, unknown> {
  if (message.type === "notice") return { type: "notice", text: message.text };
  if (message.type === "state") return { type: "state", state: stateSummary(session.state) };
  if (message.type === "dsp") return { type: "dsp", dsp: (message as unknown as { dsp: unknown }).dsp };
  if (message.type === "look") return { type: "look", look: message.look };
  if (message.type === "demoNavigate") return { type: "demoNavigate", href: message.href };
  if (message.type === "session") return { type: "session", kind: message.kind, data: message.data };
  if (message.type === "library") {
    const library = message.library as {
      rows?: { id: string; name: string; gear: string; irSlots: number[] }[];
    } | null;
    return {
      type: "library",
      rows: (library?.rows ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        gear: row.gear,
        irSlots: row.irSlots,
      })),
    };
  }
  return { type: message.type };
}

describe("Python DemoSession oracle trace", () => {
  it("matches the recorded demo actions and the JSON import", async () => {
    const session = new DemoSessionService(sessionCatalog());
    for (const entry of oracle.trace) {
      const action = entry.action;
      const target = action.name === "importDocument" ? new DemoSessionService(sessionCatalog()) : session;
      const messages =
        action.name === "importDocument"
          ? target.importDocument(session.presetDocument())
          : await session.handle(action);
      expect(messages.map((message) => summary(target, message))).toEqual(entry.messages);
    }
  });
});
