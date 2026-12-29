// Optimizer and lighter-version jobs for the live session (library_backend.py): validate the capture
// and hand the job to its operation module.

import type { INamProcessor } from "../../domain/backend/nam";
import { notice } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveLibraryService } from "./LiveLibraryService";
import {
  LIGHT_LAYERS,
  LIGHT_STEPS,
  OPTIMIZE_KEYS,
  identityText,
  type OptimizeKey,
  type PendingJob,
} from "./LiveOptimizeShared";
import { launchLightJob } from "./LiveLightJob";
import { launchOptimizeJob } from "./LiveOptimizeJob";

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
  readonly library: LiveLibraryService;
  readonly processor?: INamProcessor;
  readonly converterPath?: string;
  readonly workspace: string;
  readonly ready: () => boolean;
  readonly needTools: (doing: "optimize" | "light", pending: PendingJob) => ServerMessage[];
  readonly emit: (messages: ServerMessage[]) => void;
  readonly notify: () => void;
  readonly track: (task: Promise<void>) => void;
  optimize: Record<string, unknown> | null = null;
  light: Record<string, unknown> | null = null;
  optimizeJobId = "";
  lightJobId = "";
  private counter = 0;
  closed = false;

  /** Initializes the LiveVersionJobs instance and its dependencies. */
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

  /** Implements the `statusFields` helper in the live version jobs module. */
  statusFields(): Record<string, unknown> {
    return { optimize: this.optimize, light: this.light };
  }

  /** Checks whether the value is a busy. */
  isBusy(): boolean {
    return this.optimize?.["running"] === true || this.light?.["running"] === true;
  }

  /** Implements the `optimizeAction` helper in the live version jobs module. */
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
    return launchOptimizeJob(this, identity, key, entry);
  }

  /** Implements the `lightAction` helper in the live version jobs module. */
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
    return launchLightJob(this, identity, layers, quality, entry);
  }

  /** Implements the `cancel` operation. */
  cancel(kind: "optimize" | "light"): void {
    const jobId = kind === "optimize" ? this.optimizeJobId : this.lightJobId;
    if (jobId) this.processor?.cancel(jobId);
  }

  /** Implements the `close` operation. */
  close(): void {
    this.closed = true;
    this.cancel("optimize");
    this.cancel("light");
  }

  /** Implements the `engineAvailable` helper in the live version jobs module. */
  private engineAvailable(): boolean {
    return this.processor !== undefined && this.converterPath !== undefined;
  }

  /** Implements the `nextJobId` helper in the live version jobs module. */
  nextJobId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }
}
