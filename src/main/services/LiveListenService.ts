// The live session's A/B Hear flow (nam_ab.py, library_backend.start_listen): pick a guitar source,
// reuse or render a matched pair through the NAM sidecar, play original then pedal on this PC.

import { existsSync } from "node:fs";
import { join } from "node:path";

import type { INamProcessor } from "../../domain/backend/nam";
import type { CatalogEntry } from "../../domain/backend/library";
import { notice } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveLibraryService } from "./LiveLibraryService";
import { errorText, identityText, type PendingJob } from "./LiveOptimizeShared";
import { DefaultListenPlayer, type ListenPlayer } from "./LiveListenPlayer";
import { playListenPair } from "./LiveListenPlayback";
import { cancelListenRender, startListenRender } from "./LiveListenRender";
import {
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

type Pair = { capture: string; version: string; key: string };
type PairResult = Pair | { messages: ServerMessage[] };

export class LiveListenService {
  readonly library: LiveLibraryService;
  readonly processor?: INamProcessor;
  private readonly converterPath?: string;
  private readonly workspace: string;
  private readonly ready: () => boolean;
  private readonly needTools: (doing: "listen", pending: PendingJob) => ServerMessage[];
  readonly emit: (messages: ServerMessage[]) => void;
  readonly notify: () => void;
  readonly track: (task: Promise<void>) => void;
  private readonly sourceOptions: ListenSourceOptions;
  readonly player: ListenPlayer;
  listening: Record<string, unknown> | null = null;
  listenSource: string | null = null;
  renderJobId = "";
  generation = 0;
  playToken = 0;
  private counter = 0;
  closed = false;

  /** Initializes the LiveListenService instance and its dependencies. */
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

  /** Implements the `statusFields` helper in the live listen service module. */
  statusFields(): Record<string, unknown> {
    if (this.listenSource === null) this.listenSource = this.resolveSourceName();
    return { listen: this.listening, listen_source: this.listenSource };
  }

  /** Checks whether the value is a busy. */
  isBusy(): boolean {
    return this.listening?.["running"] === true;
  }

  /** Implements the `listenAction` helper in the live listen service module. */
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

  /** Implements the `stop` operation. */
  stop(): ServerMessage[] {
    cancelListenRender(this);
    this.playToken += 1;
    this.player.stop();
    this.listening = null;
    this.notify();
    return [];
  }

  /** Implements the `close` operation. */
  close(): void {
    this.closed = true;
    cancelListenRender(this);
    this.playToken += 1;
    this.player.stop();
    this.listening = null;
  }

  /** Resolves the source name. */
  private resolveSourceName(): string {
    try {
      return pickListenSource(this.sourceOptions)?.name ?? "";
    } catch {
      return "";
    }
  }

  /** Implements the `pairFor` helper in the live listen service module. */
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

  /** Implements the `launch` helper in the live listen service module. */
  private launch(
    identity: string,
    key: string,
    capture: string,
    version: string,
    source: ListenSource,
  ): ServerMessage[] {
    cancelListenRender(this);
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
      playListenPair(this, identity, key, renders, cache);
      return [];
    }
    startListenRender(this, { processor, converter, renders, cache, source, capture, version, identity, key });
    return [];
  }

  /** Implements the `failStart` helper in the live listen service module. */
  private failStart(identity: string, key: string, error: unknown): ServerMessage[] {
    const text = errorText(error);
    this.listening = { id: identity, key, error: text, running: false };
    this.notify();
    return notice(text);
  }

  /** Implements the `nextJobId` helper in the live listen service module. */
  nextJobId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }
}
