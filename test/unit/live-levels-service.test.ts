import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { wavFromSamples } from "../../src/domain/backend/ir";
import { outputGain } from "../../src/domain/backend/live/levels/routing";
import { trimValue } from "../../src/domain/backend/live/levels/plan";
import { LiveSessionService } from "../../src/domain/backend/live";
import type { NamMeasureInput, NamMeasureOutput } from "../../src/domain/backend/nam";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { FakeNamProcessor } from "./fixtures/fakeNamProcessor";
import {
  FakeLiveEditor,
  liveCatalog,
  liveDefaults,
  liveEditBuffer,
  liveSymbolEntries,
} from "./fixtures/liveSessionFixture";
import { LiveLevelsService } from "../../src/main/services/LiveLevelsService";
import { LiveLevelsSession } from "../../src/main/services/LiveLevelsSession";

const folders: string[] = [];

async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-level-service-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

interface Harness {
  folder: string;
  live: LiveSessionService;
  editor: FakeLiveEditor;
  processor: FakeNamProcessor;
  service: LiveLevelsService;
  emitted: ServerMessage[];
  nam: string;
}

async function harness(options: { nam?: boolean } = {}): Promise<Harness> {
  const folder = await workspace();
  const editor = new FakeLiveEditor({ blob: liveEditBuffer() });
  const live = new LiveSessionService(liveCatalog(), {
    editor,
    symbolEntries: liveSymbolEntries(),
    defaults: liveDefaults(),
  });
  const processor = new FakeNamProcessor();
  const nam = join(folder, "nam-v3.wav");
  await writeFile(nam, wavFromSamples([0.1, -0.1, 0.2]));
  const emitted: ServerMessage[] = [];
  let service!: LiveLevelsService;
  service = new LiveLevelsService({
    session: new LiveLevelsSession(live),
    processor,
    folder,
    findNamInput: () => (options.nam === false ? null : nam),
    sleep: async () => undefined,
    now: () => new Date("2026-01-02T03:04:05.000Z"),
    status: () => ({ level: service.view() }),
    emit: (messages) => emitted.push(...messages),
  });
  return { folder, live, editor, processor, service, emitted, nam };
}

function statusMessages(emitted: ServerMessage[]): Record<string, unknown>[] {
  return emitted.flatMap((message) =>
    message.type === "session" && message.kind === "status" && message.data
      ? [message.data as Record<string, unknown>]
      : [],
  );
}

function scan(service: LiveLevelsService, signal = "nam"): ServerMessage[] | Promise<ServerMessage[]> {
  return service.handle("levelScan", JSON.stringify({ presets: [], snapshots: "all", signal }));
}

describe("LiveLevelsService", () => {
  it("scans each snapshot with progress and restores the original edit buffer, snapshot and history", async () => {
    const h = await harness();
    const originalBlob = h.live.blob;
    const originalCurrent = { ...h.live.currentPreset };
    const originalSnapshot = h.live.state.snapshot;
    const before = h.live.undoBlobs.length;
    await scan(h.service);
    await h.service.settled();
    const view = h.service.view();
    expect(view.running).toBeNull();
    expect(view.rows).toHaveLength(h.live.state.snapshots.length);
    expect(view.rows[0]).toMatchObject({ preset: 0, snapshot: 1, lufs: -12 });
    expect(Buffer.from(h.live.blob).equals(Buffer.from(originalBlob))).toBe(true);
    expect(h.live.currentPreset).toEqual(originalCurrent);
    expect(h.live.state.snapshot).toBe(originalSnapshot);
    expect(h.live.undoBlobs).toHaveLength(before);
    expect(h.editor.saves).toEqual([]);
    expect(h.processor.calls.filter((call) => call.method === "measure")).toHaveLength(view.rows.length);
    expect(
      statusMessages(h.emitted).some(
        (data) => data["level"] && (data["level"] as { running?: string }).running === "scanning",
      ),
    ).toBe(true);
    expect(
      statusMessages(h.emitted).some(
        (data) => data["level"] && (data["level"] as { running?: string }).running === null,
      ),
    ).toBe(true);
  });

  it("restores the original preset and buffer after a scan failure", async () => {
    const h = await harness();
    const originalBlob = h.live.blob;
    const originalCurrent = { ...h.live.currentPreset };
    h.processor.onMeasure = () => Promise.reject(new Error("No sound came out."));
    await scan(h.service);
    await h.service.settled();
    expect(h.service.view().error).toContain("No sound came out.");
    expect(h.service.view().message).toContain("Scan stopped");
    expect(Buffer.from(h.live.blob).equals(Buffer.from(originalBlob))).toBe(true);
    expect(h.live.currentPreset).toEqual(originalCurrent);
  });

  it("rejects a parallel scan while one is running and cancels the active measurement", async () => {
    const h = await harness();
    const originalBlob = h.live.blob;
    let started!: () => void;
    const measureStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    let finish!: (value: NamMeasureOutput) => void;
    const pending = new Promise<NamMeasureOutput>((resolve) => {
      finish = resolve;
    });
    h.processor.onMeasure = () => {
      started();
      return pending;
    };
    await scan(h.service);
    await measureStarted;
    const busy = await h.service.handle("levelScan", JSON.stringify({ presets: [], snapshots: "all", signal: "nam" }));
    expect(busy).toEqual([{ type: "notice", text: "Levels is busy; wait for it or Cancel." }]);
    await h.service.handle("levelCancel", undefined);
    finish({ lufs: -12, peak: -6 });
    await h.service.settled();
    expect(h.processor.cancelled.length).toBeGreaterThan(0);
    expect(h.service.view().message).toContain("Cancelled");
    expect(Buffer.from(h.live.blob).equals(Buffer.from(originalBlob))).toBe(true);
  });

  it("applies to the current preset without saving and can undo after a service restart", async () => {
    const h = await harness();
    await scan(h.service);
    await h.service.settled();
    const row = h.service.view().rows[0]!;
    const before = outputGain(h.live.state, 0);
    expect(before).not.toBeNull();
    const expected = trimValue(before as number, 2);
    await h.service.handle("levelApply", JSON.stringify({ changes: { [row.preset]: { [row.snapshot]: 2 } } }));
    await h.service.settled();
    expect(outputGain(h.live.state, 0)).toBe(expected);
    expect(h.editor.saves).toEqual([]);
    expect(h.live.currentPreset.modified).toBe(true);
    expect(h.service.view().undo?.presets).toEqual([row.preset]);
    expect(h.service.view().undo?.saved).toBe(false);
    expect(h.service.view().rows[0]?.applied).toBe(2);

    let restarted!: LiveLevelsService;
    restarted = new LiveLevelsService({
      session: new LiveLevelsSession(h.live),
      processor: h.processor,
      folder: h.folder,
      findNamInput: () => h.nam,
      sleep: async () => undefined,
      now: () => new Date("2026-01-02T03:04:05.000Z"),
      status: () => ({ level: restarted.view() }),
    });
    expect(restarted.view().undo?.presets).toEqual([row.preset]);
    await restarted.handle("levelUndo", undefined);
    await restarted.settled();
    expect(outputGain(h.live.state, 0)).toBe(before);
    expect(restarted.view().undo).toBeNull();
  });

  it("saves every changed preset when Apply spans more than one preset", async () => {
    const h = await harness();
    await h.service.handle("levelApply", JSON.stringify({ changes: { 0: { 1: 2 }, 1: { 1: 2 } } }));
    await h.service.settled();
    expect(h.editor.saves).toHaveLength(2);
    expect(h.editor.saves.map((save) => save[1])).toEqual([0, 1]);
    expect(h.service.view().undo).toMatchObject({ presets: [0, 1], saved: true });
    expect(h.service.view().message).toContain("saved");
  });

  it("records, reselects and removes a guitar take", async () => {
    const h = await harness();
    h.processor.onLevelRecord = async (input) => {
      const keep = String(input["keepPath"]);
      await mkdir(dirname(keep), { recursive: true });
      await writeFile(keep, wavFromSamples([0.1, -0.2, 0.3]));
      return { ok: true, peak: -20.5, playing: 10, kept: true, path: keep };
    };
    await h.service.handle("levelGuitar", "Strat · neck");
    await h.service.settled();
    const first = h.service.view().guitars;
    expect(first).toHaveLength(1);
    expect(first[0]?.name).toBe("Strat · neck");
    expect(h.service.view().lastGuitar).toBe(first[0]?.id);
    expect(h.service.view().nam).toBe(true);
    await h.service.handle("levelGuitarRemove", first[0]?.id);
    expect(h.service.view().guitars).toEqual([]);
    expect(h.service.view().lastGuitar).toBeNull();
  });

  it("uses a saved guitar recording as the scan source", async () => {
    const h = await harness({ nam: false });
    h.processor.onLevelRecord = async (input) => {
      const keep = String(input["keepPath"]);
      await mkdir(dirname(keep), { recursive: true });
      await writeFile(keep, wavFromSamples([0.1, -0.2, 0.3]));
      return { ok: true, peak: -20.5, playing: 10, kept: true, path: keep };
    };
    await h.service.handle("levelGuitar", "Player");
    await h.service.settled();
    const id = h.service.view().lastGuitar!;
    await scan(h.service, id);
    await h.service.settled();
    const measure = h.processor.calls.find((call) => call.method === "measure");
    expect(measure?.input).toMatchObject({ start: 0 });
    expect((measure?.input as NamMeasureInput).diPath).toContain("level-guitars");
  });
});
