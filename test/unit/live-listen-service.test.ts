import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { NamJobOptions, NamRenderInput } from "../../src/domain/backend/nam";
import { wavFromSamples } from "../../src/domain/backend/ir";
import { LevelGuitarStore } from "../../src/main/services/LevelGuitarStore";
import { LiveListenService } from "../../src/main/services/LiveListenService";
import { listenDataFolder, type ListenSourceOptions } from "../../src/main/services/LiveListenSource";
import type { LiveLibraryService } from "../../src/main/services/LiveLibraryService";
import type { ListenPlayer } from "../../src/main/services/LiveListenPlayer";
import { FakeNamProcessor } from "./fixtures/fakeNamProcessor";

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

function sourceOptions(root: string): ListenSourceOptions {
  return { env: { HOME: root, LOCALAPPDATA: root }, homeDir: root, platform: "linux" };
}

async function harness(options: { ready?: boolean; source?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), "hx-listen-service-"));
  roots.push(root);
  const folder = listenDataFolder(sourceOptions(root));
  await mkdir(folder, { recursive: true });
  const take = join(folder, "take.wav");
  await writeFile(take, wavFromSamples([0.1, -0.1]));
  if (options.source !== false)
    await new LevelGuitarStore({ folder }).save({
      guitars: [{ id: "g1", name: "Strat", peak: -20, when: "2026-01-01T00:00:00", file: take }],
      last: "g1",
    });
  const capture = join(root, "capture.nam");
  const version = join(root, "version.pedal.wav");
  await writeFile(capture, '{"architecture":"WaveNet"}');
  await writeFile(version, "pedal");
  const converter = join(root, "nam2ir.py");
  await writeFile(join(root, "nam_pedal.py"), "");
  const library = {
    repository: {
      entries: () => ({ cap1: { name: "Plexi" } }),
      originalPath: () => capture,
      versionPath: () => version,
    },
    messages: () => [],
  } as unknown as LiveLibraryService;
  const processor = new FakeNamProcessor();
  const tracked: Promise<void>[] = [];
  const emitted: { type: string; text?: string }[] = [];
  const played: string[] = [];
  const player: ListenPlayer = {
    play: async (path) => {
      played.push(path);
    },
    stop: () => undefined,
  };
  const needTools: string[] = [];
  const service = new LiveListenService({
    library,
    processor,
    converterPath: converter,
    workspace: root,
    ready: () => options.ready ?? true,
    needTools: (doing, pending) => {
      if (pending.kind === "listen") needTools.push(`${doing}:${pending.key}`);
      return [];
    },
    emit: (messages) => emitted.push(...messages),
    notify: () => undefined,
    track: (task) => tracked.push(task),
    player,
    ...sourceOptions(root),
  });
  async function drain(): Promise<void> {
    for (;;) {
      const current = tracked.splice(0);
      if (!current.length) return;
      await Promise.all(current);
    }
  }
  return { service, processor, library, played, emitted, needTools, drain, capture, version, root };
}

async function renderPair(input: NamRenderInput, options?: NamJobOptions) {
  options?.onProgress?.({
    jobId: options.jobId ?? "",
    stage: "render",
    step: 1,
    steps: 2,
    percent: 50,
    message: "Rendering",
  });
  await mkdir(input.out, { recursive: true });
  await writeFile(join(input.out, "original.wav"), "original");
  await writeFile(join(input.out, "pedal.wav"), "pedal");
  await writeFile(join(input.out, "match.json"), JSON.stringify({ difference: 0 }));
  return { originalLufs: -18, pedalLufs: -18, difference: 0 };
}

describe("LiveListenService", () => {
  it("reports source and progress, renders a pair, and plays original before pedal", async () => {
    const h = await harness();
    h.processor.onRender = async (input, options) => renderPair(input, options);
    h.service.listenAction("cap1", "pedal");
    expect(h.service.statusFields()).toMatchObject({
      listen_source: "Strat",
      listen: { id: "cap1", key: "pedal", running: true, source: "Strat", step: 1, steps: 2 },
    });
    await h.drain();
    expect(h.played).toHaveLength(2);
    expect(h.played[0]).toMatch(/original\.wav$/);
    expect(h.played[1]).toMatch(/pedal\.wav$/);
    expect(h.emitted.some((message) => message.type === "notice" && message.text?.includes("ready"))).toBe(true);
    expect(h.service.statusFields()["listen"]).toBeNull();
  });

  it("reuses a compatible cached pair instead of rendering again", async () => {
    const h = await harness();
    h.processor.onRender = async (input, options) => renderPair(input, options);
    h.service.listenAction("cap1", "pedal");
    await h.drain();
    h.service.listenAction("cap1", "pedal");
    await h.drain();
    expect(h.processor.calls.filter((call) => call.method === "render")).toHaveLength(1);
    expect(h.played).toHaveLength(4);
  });

  it("offers the training-tools download and does not render when tools are missing", async () => {
    const h = await harness({ ready: false });
    h.processor.onRender = async (input, options) => renderPair(input, options);
    const messages = h.service.listenAction("cap1", "pedal");
    expect(messages.some((message) => message.type === "notice" && message.text.includes("Training tools"))).toBe(true);
    expect(h.needTools).toEqual(["listen:pedal"]);
    expect(h.processor.calls.filter((call) => call.method === "render")).toEqual([]);
  });

  it("does not start a render without a usable source", async () => {
    const h = await harness({ source: false });
    h.processor.onRender = async (input, options) => renderPair(input, options);
    const messages = h.service.listenAction("cap1", "pedal");
    expect(messages[0]).toMatchObject({ type: "notice" });
    expect(h.processor.calls).toEqual([]);
  });

  it("reports a render error without starting playback", async () => {
    const h = await harness();
    h.processor.onRender = () => Promise.reject(new Error("The render failed."));
    h.service.listenAction("cap1", "pedal");
    await h.drain();
    expect(h.played).toEqual([]);
    expect(h.service.statusFields()["listen"]).toMatchObject({
      id: "cap1",
      key: "pedal",
      running: false,
      error: "The render failed.",
    });
  });

  it("cancels an active render and stops playback", async () => {
    const h = await harness();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.processor.onRender = async (input, options) => {
      options?.onProgress?.({ jobId: options.jobId ?? "", stage: "render", percent: 10 });
      await gate;
      return renderPair(input, options);
    };
    h.service.listenAction("cap1", "pedal");
    expect(h.service.statusFields()["listen"]).toMatchObject({ running: true });
    h.service.stop();
    expect(h.processor.cancelled.length).toBe(1);
    expect(h.service.statusFields()["listen"]).toBeNull();
    release();
    await h.drain();
    expect(h.played).toEqual([]);
  });

  it("cleans up on close", async () => {
    const h = await harness();
    let release!: () => void;
    h.processor.onRender = async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { originalLufs: -18, pedalLufs: -18, difference: 0 };
    };
    h.service.listenAction("cap1", "pedal");
    h.service.close();
    expect(h.processor.cancelled.length).toBe(1);
    expect(h.service.statusFields()["listen"]).toBeNull();
    release();
    await h.drain();
    expect(h.played).toEqual([]);
  });
});
