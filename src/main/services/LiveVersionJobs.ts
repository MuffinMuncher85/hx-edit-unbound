// Optimizer and lighter-version jobs for the live session (library_backend.py): validate the capture,
// run the NAM sidecar's optimize job, keep the produced version and report progress.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { INamProcessor, NamJobProgress, NamOptimizeOutput } from "../../domain/backend/nam";
import type { CatalogEntry } from "../../domain/backend/library";
import { notice } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveLibraryService } from "./LiveLibraryService";
import {
  LIGHT_LAYERS,
  LIGHT_STEPS,
  OPTIMIZE_KEYS,
  STANDARD_STEPS,
  cancelledError,
  errorText,
  identityText,
  jobFields,
  unlinkQuiet,
  type OptimizeKey,
  type PendingJob,
} from "./LiveOptimizeShared";

export interface LiveVersionJobsOptions {
  library: LiveLibraryService;
  processor?: INamProcessor;
  converterPath?: string;
  workspace: string;
  ready: () => boolean;
  needTools: (doing: "optimize" | "light", pending: PendingJob) => ServerMessage[];
  emit: (messages: ServerMessage[]) => void;
  notify: () => void;
  track: (task: Promise<void>) => void;
}

export class LiveVersionJobs {
  private readonly library: LiveLibraryService;
  private readonly processor?: INamProcessor;
  private readonly converterPath?: string;
  private readonly workspace: string;
  private readonly ready: () => boolean;
  private readonly needTools: (doing: "optimize" | "light", pending: PendingJob) => ServerMessage[];
  private readonly emit: (messages: ServerMessage[]) => void;
  private readonly notify: () => void;
  private readonly track: (task: Promise<void>) => void;
  private optimize: Record<string, unknown> | null = null;
  private light: Record<string, unknown> | null = null;
  private optimizeJobId = "";
  private lightJobId = "";
  private counter = 0;
  private closed = false;

  constructor(options: LiveVersionJobsOptions) {
    this.library = options.library;
    this.processor = options.processor;
    this.converterPath = options.converterPath;
    this.workspace = options.workspace;
    this.ready = options.ready;
    this.needTools = options.needTools;
    this.emit = options.emit;
    this.notify = options.notify;
    this.track = options.track;
  }

  statusFields(): Record<string, unknown> {
    return { optimize: this.optimize, light: this.light };
  }

  optimizeAction(identityValue: unknown, keyValue: unknown): ServerMessage[] {
    const identity = identityText(identityValue);
    const entry = identity ? this.library.repository.entries()[identity] : undefined;
    if (!entry) return notice("That capture is not in the NAM library.");
    if (typeof keyValue !== "string" || !OPTIMIZE_KEYS.has(keyValue)) return notice("Unknown lighter version.");
    const key = keyValue as OptimizeKey;
    if (key === "pedal" && String(entry.gear ?? "").toLowerCase() !== "pedal") {
      return notice("The Pedal version is for pedal captures only.");
    }
    if (entry.canTrain === false) return notice("This capture has no original .nam file to train from.");
    if (!this.engineAvailable()) return notice("Training tools are not available in this live session yet.");
    if (!this.ready()) return this.needTools("optimize", { kind: "optimize", identity, key });
    return this.launchOptimize(identity, key, entry);
  }

  lightAction(identityValue: unknown, specValue: unknown): ServerMessage[] {
    const spec = typeof specValue === "string" ? specValue : "";
    const cut = spec.indexOf(":");
    const layers = cut < 0 ? "" : spec.slice(0, cut);
    const quality = cut < 0 ? "" : spec.slice(cut + 1);
    if (!LIGHT_LAYERS.has(layers) || !Object.prototype.hasOwnProperty.call(LIGHT_STEPS, quality)) {
      return notice("Choose a layer count and a training length.");
    }
    const identity = identityText(identityValue);
    const entry = identity ? this.library.repository.entries()[identity] : undefined;
    if (!entry) return notice("That capture is not in the NAM library.");
    if (entry.canTrain === false) return notice("This capture has no original .nam file to train from.");
    if (!this.engineAvailable()) return notice("Training tools are not available in this live session yet.");
    if (!this.ready()) return this.needTools("light", { kind: "light", identity, spec });
    return this.launchLight(identity, layers, quality, entry);
  }

  cancel(kind: "optimize" | "light"): void {
    const jobId = kind === "optimize" ? this.optimizeJobId : this.lightJobId;
    if (jobId) this.processor?.cancel(jobId);
  }

  close(): void {
    this.closed = true;
    this.cancel("optimize");
    this.cancel("light");
  }

  private engineAvailable(): boolean {
    return this.processor !== undefined && this.converterPath !== undefined;
  }

  private launchOptimize(identity: string, key: OptimizeKey, entry: CatalogEntry): ServerMessage[] {
    const capture = this.library.repository.originalPath(identity, entry);
    if (!capture) return notice("This capture has no original .nam file to train from.");
    const processor = this.processor;
    const converter = this.converterPath;
    if (!processor || !converter) return notice("Training tools are not available in this live session yet.");
    const output = join(this.workspace, `${identity}.${key}.part`);
    try {
      mkdirSync(this.workspace, { recursive: true });
    } catch (error) {
      this.optimize = { id: identity, key, error: errorText(error), running: false };
      return notice(errorText(error));
    }
    const jobId = this.nextJobId("optimize");
    this.optimizeJobId = jobId;
    this.optimize = {
      id: identity,
      key,
      running: true,
      step: 0,
      steps: key === "pedal" ? 0 : STANDARD_STEPS,
    };
    this.light = null;
    this.track(this.runOptimize(processor, converter, jobId, identity, key, capture, output));
    return [];
  }

  private async runOptimize(
    processor: INamProcessor,
    converter: string,
    jobId: string,
    identity: string,
    key: OptimizeKey,
    capture: string,
    output: string,
  ): Promise<void> {
    try {
      const result = await processor.optimize(
        {
          fitter: "",
          capture,
          source: capture,
          version: key,
          output,
          converter,
        },
        { jobId, onProgress: (progress) => this.onOptimizeProgress(progress, identity, key) },
      );
      this.keepOptimize(identity, key, output, result);
    } catch (error) {
      this.failOptimize(identity, key, output, error);
    } finally {
      if (this.optimizeJobId === jobId) this.optimizeJobId = "";
    }
  }

  private onOptimizeProgress(progress: NamJobProgress, identity: string, key: string): void {
    if (this.closed) return;
    const state: Record<string, unknown> = {
      ...(this.optimize ?? {}),
      ...jobFields(progress),
      id: identity,
      key,
    };
    state["running"] = !state["done"] && !state["error"];
    this.optimize = state;
    this.notify();
  }

  private failOptimize(identity: string, key: string, output: string, error: unknown): void {
    unlinkQuiet(output);
    this.optimize = {
      ...(this.optimize ?? {}),
      id: identity,
      key,
      running: false,
      error: errorText(error),
      ...(cancelledError(error) ? { cancelled: true } : {}),
    };
    this.notify();
  }

  private keepOptimize(identity: string, key: OptimizeKey, output: string, result: NamOptimizeOutput): void {
    const state: Record<string, unknown> = {
      ...(this.optimize ?? {}),
      ...result,
      id: identity,
      key,
      running: false,
      done: true,
    };
    try {
      const metric = key === "pedal" ? result.esr : result.after;
      this.library.repository.addVersion(identity, key, output, {
        ...(typeof metric === "number" ? { error: metric } : {}),
        ...(typeof result.converter === "string" ? { converter: result.converter } : {}),
      });
      unlinkQuiet(output);
      this.optimize = state;
      this.notify();
      this.emit(this.library.messages());
    } catch (error) {
      unlinkQuiet(output);
      const text = `Could not keep the ${key} version: ${errorText(error)}`;
      this.optimize = { ...state, error: text };
      this.notify();
      this.emit(notice(text));
    }
  }

  private launchLight(identity: string, layers: string, quality: string, entry: CatalogEntry): ServerMessage[] {
    const capture = this.library.repository.originalPath(identity, entry);
    if (!capture) return notice("This capture has no original .nam file to train from.");
    const processor = this.processor;
    const converter = this.converterPath;
    if (!processor || !converter) return notice("Training tools are not available in this live session yet.");
    const output = join(this.workspace, `${identity}.light${layers}.part`);
    try {
      mkdirSync(this.workspace, { recursive: true });
    } catch (error) {
      this.light = { id: identity, error: errorText(error), running: false };
      return notice(errorText(error));
    }
    const key = "light" + layers;
    const jobId = this.nextJobId("light");
    this.lightJobId = jobId;
    this.light = {
      id: identity,
      key,
      running: true,
      step: 0,
      steps: LIGHT_STEPS[quality] ?? STANDARD_STEPS,
      layers: Number(layers),
      quality,
    };
    this.track(this.runLight(processor, converter, jobId, identity, layers, quality, capture, output));
    return [];
  }

  private async runLight(
    processor: INamProcessor,
    converter: string,
    jobId: string,
    identity: string,
    layers: string,
    quality: string,
    capture: string,
    output: string,
  ): Promise<void> {
    const key = "light" + layers;
    const steps = LIGHT_STEPS[quality] ?? STANDARD_STEPS;
    try {
      const result = await processor.optimize(
        {
          fitter: "",
          capture,
          source: capture,
          version: key,
          output,
          converter,
          layers: Number(layers),
          steps,
        },
        { jobId, onProgress: (progress) => this.onLightProgress(progress, identity, key) },
      );
      this.keepLight(identity, layers, key, output, result);
    } catch (error) {
      this.failLight(identity, layers, key, output, error);
    } finally {
      if (this.lightJobId === jobId) this.lightJobId = "";
    }
  }

  private onLightProgress(progress: NamJobProgress, identity: string, key: string): void {
    if (this.closed) return;
    const state: Record<string, unknown> = {
      ...(this.light ?? {}),
      ...jobFields(progress),
      id: identity,
      key,
    };
    state["running"] = !state["done"] && !state["error"];
    this.light = state;
    this.notify();
  }

  private failLight(identity: string, layers: string, key: string, output: string, error: unknown): void {
    unlinkQuiet(output);
    this.light = {
      ...(this.light ?? {}),
      id: identity,
      key,
      layers: Number(layers),
      running: false,
      error: errorText(error),
      ...(cancelledError(error) ? { cancelled: true } : {}),
    };
    this.notify();
  }

  private keepLight(identity: string, layers: string, key: string, output: string, result: NamOptimizeOutput): void {
    const state: Record<string, unknown> = {
      ...(this.light ?? {}),
      ...result,
      id: identity,
      key,
      layers: Number(layers),
      running: false,
      done: true,
    };
    const versionKey = key === "light16" || key === "light14" ? key : null;
    if (versionKey === null) {
      unlinkQuiet(output);
      this.light = state;
      this.notify();
      this.emit(notice("That layer count has no Floor block; the trained file was not kept."));
      return;
    }
    try {
      const metric = result.after;
      this.library.repository.addVersion(identity, versionKey, output, {
        ...(typeof metric === "number" ? { error: metric } : {}),
        ...(typeof result.converter === "string" ? { converter: result.converter } : {}),
      });
      unlinkQuiet(output);
      this.light = { ...state, key: versionKey };
      this.notify();
      this.emit(this.library.messages());
    } catch (error) {
      unlinkQuiet(output);
      const text = `Could not keep the lighter version: ${errorText(error)}`;
      this.light = { ...state, error: text };
      this.notify();
      this.emit(notice(text));
    }
  }

  private nextJobId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }
}
