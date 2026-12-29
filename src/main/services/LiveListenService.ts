// The live session's A/B Hear flow (nam_ab.py, library_backend.start_listen): pick a guitar source,
// reuse or render a matched pair through the NAM sidecar, play original then pedal on this PC.

import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import type { INamProcessor, NamJobProgress, NamRenderInput } from "../../domain/backend/nam";
import type { CatalogEntry } from "../../domain/backend/library";
import { notice } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveLibraryService } from "./LiveLibraryService";
import { errorText, identityText, jobFields, type PendingJob } from "./LiveOptimizeShared";
import { DefaultListenPlayer, type ListenPlayer } from "./LiveListenPlayer";
import {
  LISTEN_SIDES,
  ListenRenders,
  listenCacheKey,
  pickListenSource,
  type ListenSource,
  type ListenSourceOptions,
} from "./LiveListenSource";

export interface LiveListenServiceOptions {
  library: LiveLibraryService;
  processor?: INamProcessor;
  converterPath?: string;
  workspace: string;
  ready: () => boolean;
  needTools: (doing: "listen", pending: PendingJob) => ServerMessage[];
  emit: (messages: ServerMessage[]) => void;
  notify: () => void;
  track: (task: Promise<void>) => void;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
  player?: ListenPlayer;
}

interface RenderArgs {
  processor: INamProcessor;
  fitter: string;
  renders: ListenRenders;
  cache: string;
  source: ListenSource;
  capture: string;
  version: string;
  identity: string;
  key: string;
  jobId: string;
  token: number;
}

type Pair = { capture: string; version: string; key: string };
type PairResult = Pair | { messages: ServerMessage[] };

function listenFitterPath(converter: string): string {
  const pinned = join(dirname(resolve(converter)), "helix-lt-nam-fit", "tools", "nam_pedal.py");
  return existsSync(pinned) ? pinned : join(dirname(converter), "nam_pedal.py");
}

function renderInput(args: RenderArgs, work: string): NamRenderInput {
  return {
    fitter: args.fitter,
    capture: args.capture,
    version: args.version,
    source: args.source.path,
    out: join(work, "pair"),
    start: args.source.start,
    ...(args.source.seconds !== null ? { seconds: args.source.seconds } : {}),
    ...(args.source.peak !== null ? { peak: args.source.peak } : {}),
  };
}

export class LiveListenService {
  private readonly library: LiveLibraryService;
  private readonly processor?: INamProcessor;
  private readonly converterPath?: string;
  private readonly workspace: string;
  private readonly ready: () => boolean;
  private readonly needTools: (doing: "listen", pending: PendingJob) => ServerMessage[];
  private readonly emit: (messages: ServerMessage[]) => void;
  private readonly notify: () => void;
  private readonly track: (task: Promise<void>) => void;
  private readonly sourceOptions: ListenSourceOptions;
  private readonly player: ListenPlayer;
  private listening: Record<string, unknown> | null = null;
  private listenSource: string | null = null;
  private renderJobId = "";
  private generation = 0;
  private playToken = 0;
  private counter = 0;
  private closed = false;

  constructor(options: LiveListenServiceOptions) {
    this.library = options.library;
    this.processor = options.processor;
    this.converterPath = options.converterPath;
    this.workspace = options.workspace;
    this.ready = options.ready;
    this.needTools = options.needTools;
    this.emit = options.emit;
    this.notify = options.notify;
    this.track = options.track;
    this.sourceOptions = {
      ...(options.env ? { env: options.env } : {}),
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
    };
    this.player =
      options.player ??
      new DefaultListenPlayer({
        ...(options.platform ? { platform: options.platform } : {}),
      });
  }

  statusFields(): Record<string, unknown> {
    if (this.listenSource === null) this.listenSource = this.resolveSourceName();
    return { listen: this.listening, listen_source: this.listenSource };
  }

  listenAction(identityValue: unknown, keyValue: unknown): ServerMessage[] {
    const identity = identityText(identityValue);
    const entry = identity ? this.library.repository.entries()[identity] : undefined;
    if (!entry) return notice("That capture is not in the NAM library.");
    const source = pickListenSource(this.sourceOptions);
    if (!source) return notice("Record your guitar in Levels first; Hear uses that recording.");
    this.listenSource = source.name;
    const pair = this.pairFor(identity, entry, typeof keyValue === "string" ? keyValue : "");
    if ("messages" in pair) return pair.messages;
    if (!this.processor || !this.converterPath) {
      return notice("Training tools are not available in this live session yet.");
    }
    if (!this.ready()) {
      this.needTools("listen", { kind: "listen", identity, key: pair.key });
      return notice("Training tools are needed for Hear. Download them to continue.");
    }
    return this.launch(identity, pair.key, pair.capture, pair.version, source);
  }

  stop(): ServerMessage[] {
    this.cancelRender();
    this.playToken += 1;
    this.player.stop();
    this.listening = null;
    this.notify();
    return [];
  }

  close(): void {
    this.closed = true;
    this.cancelRender();
    this.playToken += 1;
    this.player.stop();
    this.listening = null;
  }

  private resolveSourceName(): string {
    try {
      return pickListenSource(this.sourceOptions)?.name ?? "";
    } catch {
      return "";
    }
  }

  private pairFor(identity: string, entry: CatalogEntry, key: string): PairResult {
    let capture: string | null;
    let version: string;
    try {
      capture = this.library.repository.originalPath(identity, entry);
      version = this.library.repository.versionPath(identity, key);
    } catch (error) {
      return { messages: notice(errorText(error)) };
    }
    if (!capture || !existsSync(capture) || !existsSync(version)) {
      return { messages: notice("This version or its original .nam is not on this PC.") };
    }
    return { capture, version, key };
  }

  private launch(
    identity: string,
    key: string,
    capture: string,
    version: string,
    source: ListenSource,
  ): ServerMessage[] {
    this.cancelRender();
    this.playToken += 1;
    this.player.stop();
    const processor = this.processor;
    const converter = this.converterPath;
    if (!processor || !converter) return notice("Training tools are not available in this live session yet.");
    const renders = new ListenRenders(join(this.workspace, "ab-renders"));
    let cache: string;
    try {
      cache = listenCacheKey(source, capture, version);
    } catch (error) {
      return this.failStart(identity, key, error);
    }
    if (renders.lookup(cache)) {
      this.playPair(identity, key, renders, cache);
      return [];
    }
    const jobId = this.nextJobId("listen");
    const token = this.generation;
    this.renderJobId = jobId;
    this.listening = { id: identity, key, running: true, source: source.name };
    this.track(
      this.runRender({
        processor,
        fitter: listenFitterPath(converter),
        renders,
        cache,
        source,
        capture,
        version,
        identity,
        key,
        jobId,
        token,
      }),
    );
    return [];
  }

  private failStart(identity: string, key: string, error: unknown): ServerMessage[] {
    const text = errorText(error);
    this.listening = { id: identity, key, error: text, running: false };
    this.notify();
    return notice(text);
  }

  private async runRender(args: RenderArgs): Promise<void> {
    let work: string | null = null;
    try {
      if (!existsSync(args.fitter)) throw new Error("This build has no helix-lt-nam tools/nam_pedal.py.");
      mkdirSync(args.renders.folder, { recursive: true });
      work = mkdtempSync(join(args.renders.folder, ".render-"));
      await args.processor.render(renderInput(args, work), {
        jobId: args.jobId,
        onProgress: (progress) => this.onRenderProgress(progress, args),
      });
      if (!this.current(args)) return;
      this.keepPair(args, work);
    } catch (error) {
      if (this.current(args)) this.failRender(args, error);
    } finally {
      if (work) rmSync(work, { recursive: true, force: true });
      if (this.renderJobId === args.jobId) this.renderJobId = "";
    }
  }

  private keepPair(args: RenderArgs, work: string): void {
    const target = join(args.renders.folder, args.cache);
    rmSync(target, { recursive: true, force: true });
    renameSync(join(work, "pair"), target);
    args.renders.prune();
    const match = args.renders.lookup(args.cache);
    if (!match) throw new Error("The render was not kept.");
    this.emit(notice("Hear: the matched original and version are ready."));
    this.emit(this.library.messages());
    this.playPair(args.identity, args.key, args.renders, args.cache);
  }

  private onRenderProgress(progress: NamJobProgress, args: RenderArgs): void {
    if (!this.current(args)) return;
    this.listening = {
      ...(this.listening ?? {}),
      ...jobFields(progress),
      id: args.identity,
      key: args.key,
      running: true,
      source: this.listenSource ?? args.source.name,
    };
    this.notify();
  }

  private failRender(args: RenderArgs, error: unknown): void {
    this.listening = {
      id: args.identity,
      key: args.key,
      running: false,
      error: errorText(error),
    };
    this.notify();
  }

  private current(args: RenderArgs): boolean {
    return !this.closed && this.generation === args.token;
  }

  private playPair(identity: string, key: string, renders: ListenRenders, cache: string): void {
    this.player.stop();
    const token = ++this.playToken;
    this.track(this.runPlayback(token, identity, key, renders, cache));
  }

  private async runPlayback(
    token: number,
    identity: string,
    key: string,
    renders: ListenRenders,
    cache: string,
  ): Promise<void> {
    try {
      await this.playSides(token, identity, key, renders, cache);
    } catch (error) {
      if (token !== this.playToken) return;
      this.listening = { id: identity, key, error: errorText(error), running: false };
      this.notify();
    } finally {
      if (token === this.playToken) this.player.stop();
    }
  }

  private async playSides(
    token: number,
    identity: string,
    key: string,
    renders: ListenRenders,
    cache: string,
  ): Promise<void> {
    for (const which of LISTEN_SIDES) {
      if (token !== this.playToken || this.closed) return;
      this.listening = {
        id: identity,
        key,
        running: false,
        which,
        playing: which,
        source: this.listenSource ?? "",
      };
      this.notify();
      await this.player.play(renders.path(cache, which));
    }
    if (token !== this.playToken) return;
    this.listening = null;
    this.notify();
  }

  private cancelRender(): void {
    this.generation += 1;
    const jobId = this.renderJobId;
    this.renderJobId = "";
    if (jobId) this.processor?.cancel(jobId);
  }

  private nextJobId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }
}
