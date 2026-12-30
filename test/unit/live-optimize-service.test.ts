import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { inspectPayload } from "../../src/domain/backend/live/floorInventory";
import { wavFromSamples } from "../../src/domain/backend/ir";
import type {
  INamProcessor,
  NamConvertInput,
  NamConvertOutput,
  NamJobOptions,
  NamMeasureInput,
  NamMeasureOutput,
  NamOptimizeInput,
  NamOptimizeOutput,
  NamRenderInput,
  NamRenderOutput,
  NamToolsDownloadInput,
  NamToolsOutput,
} from "../../src/domain/backend/nam";
import { LiveSessionService } from "../../src/domain/backend/live";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { LiveLibraryService } from "../../src/main/services/LiveLibraryService";
import { LiveOptimizeService } from "../../src/main/services/LiveOptimizeService";
import { LiveSlotService } from "../../src/main/services/LiveSlotService";
import { NamSidecarError } from "../../src/main/services/NamSidecarClient";
import { FakeLiveEditor, liveCatalog, liveDefaults, liveSymbolEntries } from "./fixtures/liveSessionFixture";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

function namData(gear = "pedal"): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      architecture: "WaveNet",
      weights: [0.1, 0.2],
      metadata: { gear_type: gear },
    }),
  );
}

function addCapture(library: LiveLibraryService, gear = "pedal", name = "Screamer"): string {
  return library.repository.addData(namData(gear), `${name}.nam`, { source: "file" }).identity;
}

function addWavCapture(library: LiveLibraryService): string {
  const raw = wavFromSamples([0.1, 0.2, 0.3]);
  const identity = inspectPayload(raw).contentId;
  mkdirSync(library.repository.folder, { recursive: true });
  writeFileSync(join(library.repository.folder, `${identity}.wav`), raw);
  const catalog = library.repository.readCatalog();
  catalog[identity] = { name: "Wav", irName: "Wav", gear: "amp", added: "2026-12-28", format: ".wav" };
  library.repository.writeCatalog(catalog);
  return identity;
}

interface ToolsFixture {
  converter: string;
  requirements: string;
  env: Record<string, string | undefined>;
}

function toolsFixture(root: string): ToolsFixture {
  const converter = join(root, "lib", "nam", "nam2ir.py");
  mkdirSync(dirname(converter), { recursive: true });
  writeFileSync(converter, "");
  const requirements = join(root, "requirements-train.txt");
  writeFileSync(requirements, "torch==1\n");
  return { converter, requirements, env: {} };
}

function writeFitTools(converter: string): void {
  const tools = join(dirname(converter), "helix-lt-nam-fit", "tools");
  mkdirSync(tools, { recursive: true });
  for (const name of ["nam_refine.py", "nam_pedal.py", "nam2ir.py"]) writeFileSync(join(tools, name), "");
}

function markReady(root: string, tools: ToolsFixture): void {
  writeFitTools(tools.converter);
  const python = join(root, "train-python");
  writeFileSync(python, "");
  tools.env["HX_EDIT_NAM_TRAIN_PYTHON"] = python;
}

class FakeProcessor implements INamProcessor {
  optimizeCalls: { input: NamOptimizeInput; options?: NamJobOptions }[] = [];
  toolsCalls: { input: NamToolsDownloadInput; options?: NamJobOptions }[] = [];
  cancelled: string[] = [];
  optimizeHandler: (input: NamOptimizeInput, options?: NamJobOptions) => Promise<NamOptimizeOutput>;
  toolsHandler: (input: NamToolsDownloadInput, options?: NamJobOptions) => Promise<NamToolsOutput>;
  onCancel?: (jobId: string) => void;

  constructor(
    handlers: {
      optimize?: (input: NamOptimizeInput, options?: NamJobOptions) => Promise<NamOptimizeOutput>;
      tools?: (input: NamToolsDownloadInput, options?: NamJobOptions) => Promise<NamToolsOutput>;
    } = {},
  ) {
    this.optimizeHandler = handlers.optimize ?? (() => Promise.resolve({ running: false, done: true }));
    this.toolsHandler = handlers.tools ?? (() => Promise.resolve({ running: false, done: true }));
  }

  convert(_input: NamConvertInput): Promise<NamConvertOutput> {
    return Promise.resolve({});
  }
  render(_input: NamRenderInput): Promise<NamRenderOutput> {
    return Promise.resolve({});
  }
  measure(_input: NamMeasureInput): Promise<NamMeasureOutput> {
    return Promise.resolve({});
  }

  levelReady(): Promise<{ ok: boolean }> {
    return Promise.resolve({ ok: true });
  }

  levelRecord(): Promise<{ ok: boolean }> {
    return Promise.resolve({ ok: true });
  }

  optimize(input: NamOptimizeInput, options?: NamJobOptions): Promise<NamOptimizeOutput> {
    this.optimizeCalls.push({ input, ...(options ? { options } : {}) });
    return this.optimizeHandler(input, options);
  }

  toolsDownload(input: NamToolsDownloadInput, options?: NamJobOptions): Promise<NamToolsOutput> {
    this.toolsCalls.push({ input, ...(options ? { options } : {}) });
    return this.toolsHandler(input, options);
  }

  cancel(jobId: string): void {
    this.cancelled.push(jobId);
    this.onCancel?.(jobId);
  }

  dispose(): Promise<void> {
    return Promise.resolve();
  }
}

function writeOutput(input: NamOptimizeInput, bytes: number[]): void {
  writeFileSync(String(input.output), new Uint8Array(bytes));
}

interface DirectHarness {
  root: string;
  library: LiveLibraryService;
  tools: ToolsFixture;
  processor: FakeProcessor | null;
  service: LiveOptimizeService;
  pushed: ServerMessage[];
}

function directHarness(options: { tools?: "ready" | "pending"; processor?: boolean } = {}): DirectHarness {
  const root = tempRoot("hx-live-optimize-");
  const library = new LiveLibraryService({ folder: join(root, "NAM Library") });
  const tools = toolsFixture(root);
  if (options.tools === "ready") markReady(root, tools);
  const processor = options.processor === false ? null : new FakeProcessor();
  const pushed: ServerMessage[] = [];
  let status: () => Record<string, unknown> = () => ({});
  const service = new LiveOptimizeService({
    library,
    ...(processor ? { processor } : {}),
    converterPath: tools.converter,
    requirementsPath: tools.requirements,
    env: tools.env,
    workspace: join(root, "workbench"),
    status: () => status(),
    emit: (messages) => pushed.push(...messages),
  });
  status = () => service.statusFields();
  return { root, library, tools, processor, service, pushed };
}

function statusesOf(messages: ServerMessage[]): Record<string, unknown>[] {
  return messages
    .filter((message) => message.type === "session" && message.kind === "status")
    .map((message) => ((message as { data?: unknown }).data ?? {}) as Record<string, unknown>);
}

function noticeText(messages: ServerMessage[]): string {
  return messages
    .filter((message) => message.type === "notice")
    .map((message) => (message as { text?: string }).text ?? "")
    .join(" ");
}

describe("the live optimizer and training-tool jobs", () => {
  it("refuses bad prerequisites and asks for the training tools", async () => {
    const h = directHarness({ tools: "pending" });
    const pedal = addCapture(h.library, "pedal", "Screamer");
    const amp = addCapture(h.library, "amp", "Amp");
    const wav = addWavCapture(h.library);

    expect(noticeText(await h.service.handle({ do: "optimize", arg: "missing", key: "pedal" }))).toContain(
      "not in the NAM library",
    );
    expect(noticeText(await h.service.handle({ do: "optimize", arg: pedal, key: "original" }))).toContain(
      "Unknown lighter version.",
    );
    expect(noticeText(await h.service.handle({ do: "optimize", arg: amp, key: "pedal" }))).toContain(
      "for pedal captures only",
    );
    expect(noticeText(await h.service.handle({ do: "optimize", arg: wav, key: "light16" }))).toContain(
      "no original .nam file",
    );
    expect(noticeText(await h.service.handle({ do: "light", arg: pedal, key: "12:quick" }))).toContain(
      "Choose a layer count and a training length.",
    );

    const asked = await h.service.handle({ do: "optimize", arg: pedal, key: "light16" });
    expect(noticeText(asked)).toContain("Training tools are needed first.");
    const tools = h.service.statusFields()["tools"] as Record<string, unknown>;
    expect(tools).toMatchObject({ ready: false, available: true, ask: { do: "optimize" } });
    expect(h.processor?.optimizeCalls).toHaveLength(0);

    const lightAsked = await h.service.handle({ do: "light", arg: amp, key: "16:quick" });
    expect(noticeText(lightAsked)).toContain("Training tools are needed first.");
    expect((h.service.statusFields()["tools"] as Record<string, unknown>)["ask"]).toMatchObject({ do: "light" });

    await h.service.handle({ do: "toolsDismiss" });
    expect((h.service.statusFields()["tools"] as Record<string, unknown>)["ask"]).toBeUndefined();
  });

  it("reports unavailable notices and disables training without a sidecar processor", async () => {
    const h = directHarness({ tools: "ready", processor: false });
    const pedal = addCapture(h.library, "pedal", "Screamer");
    expect(noticeText(await h.service.handle({ do: "optimize", arg: pedal, key: "pedal" }))).toContain(
      "Training tools are not available in this live session yet.",
    );
    expect(noticeText(await h.service.handle({ do: "toolsDownload" }))).toContain(
      "Training tools are not available in this live session yet.",
    );
    expect(h.service.statusFields()).toMatchObject({ can_optimize: false, can_train: false });
    expect(h.service.statusFields()["tools"]).toMatchObject({ available: false, ready: false });
  });

  it("makes a Pedal version, keeps it and reports serialisable progress", async () => {
    const h = directHarness({ tools: "ready" });
    const pedal = addCapture(h.library, "pedal", "Screamer");
    const processor = h.processor!;
    processor.optimizeHandler = (input, options) => {
      options?.onProgress?.({
        jobId: options.jobId ?? "",
        stage: "optimize",
        step: 1,
        steps: 2,
        best: 0.5,
      });
      writeOutput(input, [1, 2, 3]);
      return Promise.resolve({ done: true, step: 2, steps: 2, best: 0.2, esr: 0.02, converter: "nam_pedal abc" });
    };

    expect(await h.service.handle({ do: "optimize", arg: pedal, key: "pedal" })).toEqual([]);
    await h.service.settled();

    const entry = h.library.repository.entries()[pedal]!;
    expect(entry.versions?.["pedal"]).toMatchObject({ error: 0.02, converter: "nam_pedal abc" });
    expect(Array.from(readFileSync(h.library.repository.versionPath(pedal, "pedal")))).toEqual([1, 2, 3]);
    expect(existsSync(join(h.root, "workbench", `${pedal}.pedal.part`))).toBe(false);

    const pushedStatuses = statusesOf(h.pushed);
    expect(
      pushedStatuses.some((status) => {
        const optimize = status["optimize"] as Record<string, unknown> | undefined;
        return optimize?.["running"] === true && optimize["step"] === 1;
      }),
    ).toBe(true);
    expect(pushedStatuses.at(-1)?.["optimize"]).toMatchObject({
      id: pedal,
      key: "pedal",
      running: false,
      done: true,
      step: 2,
      steps: 2,
    });
    expect(h.pushed.some((message) => message.type === "library")).toBe(true);

    const serialised = JSON.parse(JSON.stringify(h.service.statusFields())) as Record<string, unknown>;
    expect(serialised["optimize"]).toMatchObject({ id: pedal, key: "pedal", done: true });
    expect(processor.optimizeCalls[0]?.input).toMatchObject({
      capture: h.library.repository.originalPath(pedal),
      output: join(h.root, "workbench", `${pedal}.pedal.part`),
      version: "pedal",
      converter: h.tools.converter,
      fitter: "",
    });
  });

  it("makes a Light 16 version from the older trainer and drops unsupported layer counts", async () => {
    const h = directHarness({ tools: "ready" });
    const amp = addCapture(h.library, "amp", "Deluxe");
    const processor = h.processor!;
    processor.optimizeHandler = (input) => {
      writeOutput(input, [4, 5]);
      return Promise.resolve({ done: true, after: 0.03, converter: "nam_refine xyz" });
    };

    expect(await h.service.handle({ do: "light", arg: amp, key: "16:quick" })).toEqual([]);
    await h.service.settled();
    expect(processor.optimizeCalls[0]?.input).toMatchObject({
      layers: 16,
      steps: 800,
      version: "light16",
      converter: h.tools.converter,
    });
    expect(h.library.repository.entries()[amp]?.versions?.["light16"]).toMatchObject({
      error: 0.03,
      converter: "nam_refine xyz",
    });
    expect(h.service.statusFields()["light"]).toMatchObject({
      id: amp,
      key: "light16",
      layers: 16,
      quality: "quick",
      running: false,
      done: true,
    });

    expect(await h.service.handle({ do: "light", arg: amp, key: "23:deep" })).toEqual([]);
    await h.service.settled();
    expect(processor.optimizeCalls[1]?.input).toMatchObject({ layers: 23, steps: 10000 });
    expect(h.library.repository.entries()[amp]?.versions?.["light23"]).toBeUndefined();
    expect(existsSync(join(h.root, "workbench", `${amp}.light23.part`))).toBe(false);
    expect(noticeText(h.pushed)).toContain("no Floor block; the trained file was not kept");
  });

  it("cancels running optimization and light jobs and cleans their partial files", async () => {
    const h = directHarness({ tools: "ready" });
    const pedal = addCapture(h.library, "pedal", "Screamer");
    const amp = addCapture(h.library, "amp", "Deluxe");
    const processor = h.processor!;
    let rejectOptimize: ((error: unknown) => void) | null = null;
    let rejectLight: ((error: unknown) => void) | null = null;
    processor.optimizeHandler = (input, options) => {
      writeOutput(input, [1]);
      options?.onProgress?.({ jobId: options.jobId ?? "", stage: "optimize", step: 1, steps: 2 });
      return new Promise((_resolve, reject) => {
        if (input.version === "pedal") rejectOptimize = reject;
        else rejectLight = reject;
      });
    };
    processor.onCancel = (jobId) => {
      const reject = jobId.startsWith("optimize") ? rejectOptimize : rejectLight;
      reject?.(new NamSidecarError("cancelled", "Cancelled."));
    };

    await h.service.handle({ do: "optimize", arg: pedal, key: "pedal" });
    await h.service.handle({ do: "optimizeCancel" });
    await h.service.settled();
    expect(h.service.statusFields()["optimize"]).toMatchObject({
      id: pedal,
      key: "pedal",
      running: false,
      cancelled: true,
      error: "Cancelled.",
    });
    expect(existsSync(join(h.root, "workbench", `${pedal}.pedal.part`))).toBe(false);
    expect(h.library.repository.entries()[pedal]?.versions?.["pedal"]).toBeUndefined();

    await h.service.handle({ do: "light", arg: amp, key: "16:deep" });
    await h.service.handle({ do: "lightCancel" });
    await h.service.settled();
    expect(h.service.statusFields()["light"]).toMatchObject({
      id: amp,
      key: "light16",
      running: false,
      cancelled: true,
      error: "Cancelled.",
    });
    expect(existsSync(join(h.root, "workbench", `${amp}.light16.part`))).toBe(false);
    expect(processor.cancelled).toHaveLength(2);
  });

  it("reports a sidecar error and removes the partial file", async () => {
    const h = directHarness({ tools: "ready" });
    const pedal = addCapture(h.library, "pedal", "Screamer");
    h.processor!.optimizeHandler = (input) => {
      writeOutput(input, [7]);
      return Promise.reject(new Error("nam_pedal failed"));
    };

    await h.service.handle({ do: "optimize", arg: pedal, key: "pedal" });
    await h.service.settled();
    expect(h.service.statusFields()["optimize"]).toMatchObject({
      id: pedal,
      key: "pedal",
      running: false,
      error: "nam_pedal failed",
    });
    expect(h.library.repository.entries()[pedal]?.versions?.["pedal"]).toBeUndefined();
    expect(existsSync(join(h.root, "workbench", `${pedal}.pedal.part`))).toBe(false);
  });

  it("downloads the tools, reports progress and starts the waiting version job", async () => {
    const h = directHarness({ tools: "pending" });
    const pedal = addCapture(h.library, "pedal", "Screamer");
    const processor = h.processor!;
    processor.toolsHandler = async (input, options) => {
      void input;
      options?.onProgress?.({
        jobId: options.jobId ?? "",
        stage: "tools_download",
        running: true,
        step: 1,
        steps: 2,
        text: "Getting the helper scripts",
      });
      markReady(h.root, h.tools);
      return { running: false, done: true, step: 2, steps: 2, text: "The training tools are ready." };
    };
    processor.optimizeHandler = (input) => {
      writeOutput(input, [8, 9]);
      return Promise.resolve({ done: true, esr: 0.04, converter: "nam_pedal abc" });
    };

    await h.service.handle({ do: "optimize", arg: pedal, key: "pedal" });
    expect((h.service.statusFields()["tools"] as Record<string, unknown>)["ask"]).toMatchObject({ do: "optimize" });

    const started = await h.service.handle({ do: "toolsDownload" });
    expect(started).toEqual([]);
    await h.service.settled();

    expect(processor.toolsCalls[0]?.input).toMatchObject({ converter: h.tools.converter });
    expect(h.service.statusFields()["tools"]).toMatchObject({
      running: false,
      done: true,
      ready: true,
      text: "The training tools are ready.",
    });
    expect((h.service.statusFields()["tools"] as Record<string, unknown>)["ask"]).toBeUndefined();
    expect(processor.optimizeCalls).toHaveLength(1);
    expect(h.library.repository.entries()[pedal]?.versions?.["pedal"]).toMatchObject({ error: 0.04 });
    const toolStatuses = statusesOf(h.pushed).map((status) => status["tools"] as Record<string, unknown>);
    expect(toolStatuses.some((tools) => tools?.["running"] === true)).toBe(true);
  });

  it("cancels a tools download and reports the cancelled state", async () => {
    const h = directHarness({ tools: "pending" });
    const processor = h.processor!;
    let rejectTools: ((error: unknown) => void) | null = null;
    processor.toolsHandler = () =>
      new Promise((_resolve, reject) => {
        rejectTools = reject;
      });
    processor.onCancel = () => {
      rejectTools?.(new NamSidecarError("cancelled", "Cancelled."));
    };

    await h.service.handle({ do: "toolsDownload" });
    await h.service.handle({ do: "toolsCancel" });
    await h.service.settled();
    expect(h.service.statusFields()["tools"]).toMatchObject({
      running: false,
      cancelled: true,
      error: "Download cancelled.",
    });
    expect(processor.cancelled).toHaveLength(1);
  });

  it("reports removable tools, removes the training Python and keeps the helper scripts", async () => {
    const h = directHarness({ tools: "pending" });
    const home = join(h.root, "local");
    writeFitTools(h.tools.converter);
    const venv = join(home, "HX Edit NAM", "train-venv");
    mkdirSync(join(venv, "bin"), { recursive: true });
    writeFileSync(join(venv, "bin", "python"), "");
    mkdirSync(join(venv, "Scripts"), { recursive: true });
    writeFileSync(join(venv, "Scripts", "python.exe"), "");
    const requirements = readFileSync(h.tools.requirements);
    const hash = createHash("sha256").update(requirements).digest("hex").slice(0, 16);
    writeFileSync(join(venv, "hx-edit-unbound-tools.json"), JSON.stringify({ requirements: hash }));
    h.tools.env["LOCALAPPDATA"] = home;

    expect(h.service.statusFields()["tools"]).toMatchObject({
      ready: true,
      scripts: true,
      python: "ready",
      removable: true,
    });
    const removed = await h.service.handle({ do: "toolsRemove" });
    expect(removed.some((message) => message.type === "library")).toBe(true);
    expect(existsSync(venv)).toBe(false);
    expect(existsSync(join(dirname(h.tools.converter), "helix-lt-nam-fit", "tools", "nam_pedal.py"))).toBe(true);
    expect(h.service.statusFields()["tools"]).toMatchObject({
      ready: false,
      scripts: true,
      python: "missing",
      removable: false,
    });
  });

  it("routes the checked Floor actions through the live session and pushes status on poll", async () => {
    const root = tempRoot("hx-live-optimize-session-");
    const library = new LiveLibraryService({ folder: join(root, "NAM Library") });
    const session = new LiveSessionService(liveCatalog(), {
      editor: new FakeLiveEditor(),
      symbolEntries: liveSymbolEntries(),
      defaults: liveDefaults(),
      ports: { library },
    });
    const tools = toolsFixture(root);
    markReady(root, tools);
    const processor = new FakeProcessor({
      optimize: (input) => {
        writeOutput(input, [6, 6]);
        return Promise.resolve({ done: true, esr: 0.01, converter: "nam_pedal abc" });
      },
    });
    const slots = new LiveSlotService({
      host: session,
      library,
      processor,
      converterPath: tools.converter,
      requirementsPath: tools.requirements,
      env: tools.env,
    });
    library.attachSlots(slots);
    const pedal = addCapture(library, "pedal", "Screamer");

    const answer = await session.handle({ name: "levels", value: { do: "optimize", arg: pedal, key: "pedal" } });
    const list = answer as { type: string; kind?: string; data?: unknown }[];
    const immediate = list.find((message) => message.type === "session" && message.kind === "status");
    expect(immediate?.data).toMatchObject({ can_optimize: true, can_train: true });
    await slots.optimize.settled();

    const polled = session.pollMessages();
    const finalStatus = polled
      .filter((message) => message.type === "session" && message.kind === "status")
      .map((message) => (message as { data?: unknown }).data as Record<string, unknown>)
      .at(-1);
    expect(finalStatus?.["optimize"]).toMatchObject({ id: pedal, key: "pedal", running: false, done: true });
    expect(polled.some((message) => message.type === "library")).toBe(true);
    expect(library.repository.entries()[pedal]?.versions?.["pedal"]).toMatchObject({ error: 0.01 });

    const light = (await session.handle({
      name: "levels",
      value: { do: "light", arg: pedal, key: "12:quick" },
    })) as { type: string; text?: string }[];
    expect(light[0]).toMatchObject({ type: "notice", text: "Choose a layer count and a training length." });
    expect(light.at(-1)).toMatchObject({ type: "session", kind: "status" });
    const dismissed = (await session.handle({ name: "levels", value: { do: "toolsDismiss" } })) as {
      type: string;
      kind?: string;
    }[];
    expect(dismissed.at(-1)).toMatchObject({ type: "session", kind: "status" });
  });
});
