import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LiveSessionService } from "../../src/domain/backend/live";
import { wavFromSamples } from "../../src/domain/backend/ir";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { LiveLibraryService } from "../../src/main/services/LiveLibraryService";
import { LiveSlotService } from "../../src/main/services/LiveSlotService";
import { LevelGuitarStore } from "../../src/main/services/LevelGuitarStore";
import { FakeNamProcessor } from "./fixtures/fakeNamProcessor";
import {
  FakeLiveEditor,
  liveCatalog,
  liveDefaults,
  liveEditBuffer,
  liveSymbolEntries,
} from "./fixtures/liveSessionFixture";

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

function statusOf(messages: ServerMessage[]): Record<string, unknown> {
  const message = messages.find((item) => item.type === "session" && item.kind === "status");
  return (message?.type === "session" ? message.data : {}) as Record<string, unknown>;
}

describe("Levels through the live session action boundary", () => {
  it("serves Level state, runs a scan and queues progress instead of an unavailable notice", async () => {
    const root = await mkdtemp(join(tmpdir(), "hx-level-wiring-"));
    folders.push(root);
    const editor = new FakeLiveEditor({ blob: liveEditBuffer() });
    const library = new LiveLibraryService({ folder: join(root, "NAM Library") });
    const session = new LiveSessionService(liveCatalog(), {
      editor,
      symbolEntries: liveSymbolEntries(),
      defaults: liveDefaults(),
      ports: { library },
    });
    const processor = new FakeNamProcessor();
    const slots = new LiveSlotService({ host: session, library, processor });
    library.attachSlots(slots);

    const store = new LevelGuitarStore({ folder: root });
    const take = join(root, "level-guitars", "take.wav");
    await mkdir(join(root, "level-guitars"), { recursive: true });
    await writeFile(take, wavFromSamples([0.1, -0.1]));
    await store.save({
      guitars: [{ id: "g1", name: "Strat", peak: -20, when: "2026-01-01T00:00:00.000Z", file: take }],
      last: "g1",
    });

    const opened = (await session.handle({
      name: "levels",
      value: { do: "open", page: "level" },
    })) as ServerMessage[];
    const initial = statusOf(opened);
    expect(initial["levelPage"]).toBe(true);
    expect(initial["level"]).toMatchObject({ running: null, guitars: [{ id: "g1", name: "Strat" }] });

    const scanning = (await session.handle({
      name: "levels",
      value: {
        do: "levelScan",
        arg: JSON.stringify({ presets: [], snapshots: "all", signal: "g1" }),
      },
    })) as ServerMessage[];
    expect(scanning.some((message) => message.type === "notice")).toBe(false);
    await slots.levels.settled();
    const view = slots.status()["level"] as { rows?: unknown[]; running?: string | null };
    expect(view.running).toBeNull();
    expect(view.rows?.length).toBeGreaterThan(0);
    const queued = session.pollMessages();
    expect(queued.some((message) => message.type === "session" && message.kind === "status")).toBe(true);
    expect(
      queued.some(
        (message) =>
          message.type === "session" &&
          message.kind === "status" &&
          ((message.data?.["level"] as { rows?: unknown[] } | undefined)?.rows?.length ?? 0) > 0,
      ),
    ).toBe(true);
  });

  it("does not answer Level actions with the retired unavailable notice", async () => {
    const root = await mkdtemp(join(tmpdir(), "hx-level-wiring-"));
    folders.push(root);
    const library = new LiveLibraryService({ folder: join(root, "NAM Library") });
    const session = new LiveSessionService(liveCatalog(), {
      editor: new FakeLiveEditor(),
      symbolEntries: liveSymbolEntries(),
      defaults: liveDefaults(),
      ports: { library },
    });
    const slots = new LiveSlotService({ host: session, library, processor: new FakeNamProcessor() });
    library.attachSlots(slots);
    for (const doName of ["levelUndo", "levelGuitarRemove", "levelCancel"]) {
      const messages = (await session.handle({
        name: "levels",
        value: { do: doName, ...(doName === "levelGuitarRemove" ? { arg: "missing" } : {}) },
      })) as ServerMessage[];
      expect(
        messages.some((message) => message.type === "notice" && message.text.includes("Levels is not available")),
      ).toBe(false);
    }
  });
});
