import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { NamJobOptions, NamRenderInput } from "../../src/domain/backend/nam";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { wavFromSamples } from "../../src/domain/backend/ir";
import { LevelGuitarStore } from "../../src/main/services/LevelGuitarStore";
import type { ListenPlayer } from "../../src/main/services/LiveListenPlayer";
import { listenDataFolder } from "../../src/main/services/LiveListenSource";
import { LiveOptimizeService } from "../../src/main/services/LiveOptimizeService";
import type { LiveLibraryService } from "../../src/main/services/LiveLibraryService";
import { FakeNamProcessor } from "./fixtures/fakeNamProcessor";

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function makeTools(root: string, converter: string, env: Record<string, string | undefined>, ready: boolean) {
  const fit = join(dirname(converter), "helix-lt-nam-fit", "tools");
  const trainer = join(root, "train-python");
  await writeFile(converter, "");
  await writeFile(join(root, "requirements-train.txt"), "");
  await writeFile(join(root, "nam_pedal.py"), "");
  if (!ready) return { fit, trainer };
  await mkdir(fit, { recursive: true });
  for (const name of ["nam_refine.py", "nam_pedal.py", "nam2ir.py"]) await writeFile(join(fit, name), "");
  await writeFile(trainer, "");
  env["HX_EDIT_NAM_TRAIN_PYTHON"] = trainer;
  return { fit, trainer };
}

async function harness(options: { ready?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), "hx-listen-wiring-"));
  roots.push(root);
  const env: Record<string, string | undefined> = { HOME: root, LOCALAPPDATA: root };
  const sourceOptions = { env, homeDir: root, platform: "linux" as const };
  const folder = listenDataFolder(sourceOptions);
  await mkdir(folder, { recursive: true });
  const take = join(folder, "take.wav");
  await writeFile(take, wavFromSamples([0.1, -0.1]));
  await new LevelGuitarStore({ folder }).save({
    guitars: [{ id: "g1", name: "Strat", peak: -20, when: "2026-01-01T00:00:00", file: take }],
    last: "g1",
  });
  const capture = join(root, "capture.nam");
  const versionFor = (key: string) => join(root, `version.${key}.wav`);
  await writeFile(capture, '{"architecture":"WaveNet"}');
  await writeFile(versionFor("pedal"), "pedal");
  await writeFile(versionFor("light16"), "light16");
  const converter = join(root, "nam2ir.py");
  const tools = await makeTools(root, converter, env, options.ready ?? true);
  const library = {
    repository: {
      entries: () => ({ cap1: { name: "Plexi" } }),
      originalPath: () => capture,
      versionPath: (_identity: string, key: string) => versionFor(key),
    },
    messages: () => [],
  } as unknown as LiveLibraryService;
  const processor = new FakeNamProcessor();
  const played: string[] = [];
  const player: ListenPlayer = {
    play: async (path) => {
      played.push(path);
    },
    stop: () => undefined,
  };
  const emitted: ServerMessage[] = [];
  const optimize = new LiveOptimizeService({
    library,
    processor,
    converterPath: converter,
    requirementsPath: join(root, "requirements-train.txt"),
    env,
    homeDir: root,
    platform: "linux",
    workspace: root,
    player,
    status: () => ({}),
    emit: (messages) => emitted.push(...messages),
  });
  return { root, env, library, processor, player, optimize, played, emitted, tools, capture, versionFor, folder, take };
}

async function renderPair(input: NamRenderInput, options?: NamJobOptions) {
  options?.onProgress?.({ jobId: options.jobId ?? "", stage: "render", step: 1, steps: 2, percent: 50 });
  await mkdir(input.out, { recursive: true });
  await writeFile(join(input.out, "original.wav"), "original");
  await writeFile(join(input.out, "pedal.wav"), "pedal");
  await writeFile(join(input.out, "match.json"), JSON.stringify({ difference: 0 }));
  return { originalLufs: -18, pedalLufs: -18, difference: 0 };
}

describe("A/B Hear through the live optimizer hub", () => {
  it("routes listen and listenStop with status and progress", async () => {
    const h = await harness();
    h.processor.onRender = async (input, options) => renderPair(input, options);
    const started = await h.optimize.handle({ do: "listen", arg: "cap1", key: "pedal" });
    expect(started.some((message) => message.type === "notice")).toBe(false);
    expect(h.optimize.statusFields()).toMatchObject({
      listen: { id: "cap1", key: "pedal", running: true, source: "Strat" },
    });
    await h.optimize.settled();
    expect(h.played).toHaveLength(2);
    expect(h.played[0]).toMatch(/original\.wav$/);
    expect(h.played[1]).toMatch(/pedal\.wav$/);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.processor.onRender = async (input, options) => {
      await gate;
      return renderPair(input, options);
    };
    await h.optimize.handle({ do: "listen", arg: "cap1", key: "light16" });
    await h.optimize.handle({ do: "listenStop" });
    expect(h.processor.cancelled.length).toBe(1);
    expect(h.optimize.statusFields()["listen"]).toBeNull();
    release();
    await h.optimize.settled();
  });

  it("retries exactly one pending Hear after the training tools are installed", async () => {
    const h = await harness({ ready: false });
    h.processor.onRender = async (input, options) => renderPair(input, options);
    const ask = await h.optimize.handle({ do: "listen", arg: "cap1", key: "pedal" });
    expect(ask[0]).toMatchObject({ type: "notice" });
    expect(ask[0]?.type === "notice" ? ask[0].text : "").toContain("Training tools");
    expect(h.optimize.statusFields()["listen"]).toBeNull();
    h.processor.onToolsDownload = async () => {
      await mkdir(h.tools.fit, { recursive: true });
      for (const name of ["nam_refine.py", "nam_pedal.py", "nam2ir.py"]) await writeFile(join(h.tools.fit, name), "");
      await writeFile(h.tools.trainer, "");
      h.env["HX_EDIT_NAM_TRAIN_PYTHON"] = h.tools.trainer;
      return { running: false, done: true, text: "The training tools are ready." };
    };
    await h.optimize.handle({ do: "toolsDownload" });
    await h.optimize.settled();
    expect(h.processor.calls.filter((call) => call.method === "render")).toHaveLength(1);
    expect(h.processor.calls.filter((call) => call.method === "tools_download")).toHaveLength(1);
    expect(h.played).toHaveLength(2);
    expect(h.optimize.statusFields()["tools"]).toMatchObject({ ready: true });
  });

  it("closes an active Hear cleanly", async () => {
    const h = await harness();
    let release!: () => void;
    h.processor.onRender = async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { originalLufs: -18, pedalLufs: -18, difference: 0 };
    };
    h.optimize.handle({ do: "listen", arg: "cap1", key: "pedal" });
    h.optimize.close();
    expect(h.processor.cancelled.length).toBe(1);
    expect(h.optimize.statusFields()["listen"]).toBeNull();
    release();
    await h.optimize.settled();
    expect(h.played).toEqual([]);
  });
});
