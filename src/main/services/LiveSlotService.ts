// The live session's User-IR slots and capture installs (live_slots.py): sync the unit's slot memory with
// the persistent library, answer the Library page's Floor actions and import dropped captures and IR WAVs.

import { dirname, join } from "node:path";

import type { ServerMessage } from "../../shared/protocol/messages";
import { putCaptureAction } from "../../domain/backend/live/liveBlockActions";
import { PREVIEW_SLOT } from "../../domain/backend/live/liveSlots";
import type { LiveHost, LiveLibraryAction, LiveSlotsPort } from "../../domain/backend/live/liveTypes";
import type { CatalogEntry } from "../../domain/backend/library";
import type { INamProcessor } from "../../domain/backend/nam";
import { prefsMessage } from "../../domain/backend/session/messages";
import type { NamConverterPort, SessionBlock } from "../../domain/backend/session/types";
import type { ListenPlayer } from "./LiveListenPlayer";
import type { LiveLevelsService } from "./LiveLevelsService";
import type { LiveLibraryService } from "./LiveLibraryService";
import { LiveOptimizeService } from "./LiveOptimizeService";
import { clearAction, libraryAction, levelsAction } from "./LiveSlotActions";
import { LiveSlotDevice, type SlotPayload } from "./LiveSlotDevice";
import { importCaptureAction, importIrAction } from "./LiveSlotImports";
import { installPut as installSlotPut, installSlot as installSlotPayload } from "./LiveSlotInstall";
import { createSlotLevels } from "./LiveSlotLevels";
import { LiveSlotPayloads } from "./LiveSlotPayloads";
import { loadSlotPrefs, slotPrefsPath, updateSlotPrefs, type SlotPrefs } from "./LiveSlotPrefs";
import {
  liveSlotEndPreview,
  liveSlotFailure,
  liveSlotIsHardwareBusy,
  liveSlotLibraryMessages,
  liveSlotSessionStatus,
  liveSlotStateFields,
  liveSlotStateMessage,
  liveSlotStatus,
} from "./LiveSlotView";

export type SlotPending =
  | { kind: "load"; identity: string }
  | { kind: "preview"; identity: string }
  | { kind: "version"; identity: string; key: string };

export interface SlotPreview {
  dsp: number;
  id: string;
  slot: number | null;
  name: string;
}

export interface LiveSlotServiceOptions {
  host: LiveHost;
  library: LiveLibraryService;
  converter?: NamConverterPort;
  cacheFolder?: string;
  processor?: INamProcessor;
  converterPath?: string;
  requirementsPath?: string;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
  now?: () => number;
  player?: ListenPlayer;
}

const AUDITION_MODELS: ReadonlySet<string> = new Set([
  "HD2_AmpNAMLite",
  "HD2_AmpNAMPedal",
  "HD2_AmpNAMLite16",
  "HD2_AmpNAMLite14",
]);

export class LiveSlotService implements LiveSlotsPort {
  readonly host: LiveHost;
  readonly library: LiveLibraryService;
  readonly device: LiveSlotDevice;
  readonly payloads: LiveSlotPayloads;
  readonly optimize: LiveOptimizeService;
  readonly levels: LiveLevelsService;
  pending: SlotPending | null = null;
  preview: SlotPreview | null = null;
  busy = false;
  error = "";
  page = "";
  prefs: SlotPrefs;

  constructor(options: LiveSlotServiceOptions) {
    this.host = options.host;
    this.library = options.library;
    this.payloads = new LiveSlotPayloads({
      repository: options.library.repository,
      ...(options.converter ? { converter: options.converter } : {}),
      ...(options.cacheFolder ? { cacheFolder: options.cacheFolder } : {}),
      ...(options.host.trace ? { trace: options.host.trace } : {}),
    });
    this.device = new LiveSlotDevice({
      editor: options.host.editor,
      repository: options.library.repository,
      ...(options.host.trace ? { trace: options.host.trace } : {}),
    });
    this.optimize = new LiveOptimizeService({
      library: options.library,
      ...(options.processor ? { processor: options.processor } : {}),
      ...(options.converterPath ? { converterPath: options.converterPath } : {}),
      ...(options.requirementsPath ? { requirementsPath: options.requirementsPath } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.player ? { player: options.player } : {}),
      workspace: join(dirname(options.library.repository.folder), "workbench"),
      status: () => this.status(),
      emit: (messages) => this.host.push(...messages),
    });
    this.levels = createSlotLevels(options, this);
    this.prefs = loadSlotPrefs(slotPrefsPath(this));
  }

  get synced(): boolean {
    return this.device.synced;
  }

  sync(): boolean {
    this.payloads.quickIndex();
    const ok = this.device.sync();
    this.error = this.device.error;
    return ok;
  }

  stateFields(): Record<string, unknown> {
    return liveSlotStateFields(this);
  }

  applyState(): void {
    Object.assign(this.host.state, this.stateFields());
  }

  selectedBlock(): SessionBlock | null {
    const selected = this.host.state.selected;
    return selected ? this.host.findBlock(selected) : null;
  }

  canPut(): boolean {
    const block = this.selectedBlock();
    if (!block || !String(block.id ?? "").startsWith("block")) return false;
    const key = this.host.catalog.models?.[String(block.model)]?.key;
    return key === "amp" || key === "preamp";
  }

  canAudition(): boolean {
    const block = this.selectedBlock();
    return block !== null && AUDITION_MODELS.has(String(block.model));
  }

  freeSlots(): number[] {
    const free: number[] = [];
    for (let slot = 1; slot < PREVIEW_SLOT; slot += 1) {
      if (!this.device.occupied(slot)) free.push(slot);
    }
    return free;
  }

  entry(identity: unknown): CatalogEntry | null {
    if (typeof identity !== "string") return null;
    return this.library.repository.entries()[identity] ?? null;
  }

  captureName(identity: string): string {
    return this.payloads.nameFor(identity);
  }

  putCapture(block: SessionBlock, slot: number, symbol?: string): ServerMessage[] {
    return putCaptureAction(this.host, block, slot, symbol);
  }

  installPut(slot: number, payload: SlotPayload, put: () => ServerMessage[]): ServerMessage[] {
    return installSlotPut(this, slot, payload, put);
  }

  installSlot(slot: number, payload: SlotPayload): void {
    installSlotPayload(this, slot, payload);
  }

  failure(error: unknown): ServerMessage[] {
    return liveSlotFailure(this, error);
  }

  notice(text: string): ServerMessage[] {
    return this.host.notice(text);
  }

  stateMessage(): ServerMessage[] {
    return liveSlotStateMessage(this);
  }

  sessionStatus(): ServerMessage[] {
    return liveSlotSessionStatus(this);
  }

  libraryMessages(): ServerMessage[] {
    return liveSlotLibraryMessages(this);
  }

  isHardwareBusy(): boolean {
    return liveSlotIsHardwareBusy(this);
  }

  status(): Record<string, unknown> {
    return liveSlotStatus(this);
  }

  endPreview(): ServerMessage[] {
    return liveSlotEndPreview(this);
  }

  handle(action: LiveLibraryAction, value: unknown): ServerMessage[] | Promise<ServerMessage[]> {
    if (action === "levels") return levelsAction(this, value);
    if (action === "library") return libraryAction(this, value);
    if (action === "clear") return clearAction(this, value);
    if (action === "prefs") return updateSlotPrefs(this, value);
    return this.notice("That library action is not available.");
  }

  importCapture(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return importCaptureAction(this, data, filename);
  }

  importIr(data: Uint8Array, filename: string): ServerMessage[] {
    return importIrAction(this, data, filename);
  }

  bootMessages(): ServerMessage[] {
    return [prefsMessage({ ...this.prefs })];
  }

  async close(): Promise<void> {
    this.pending = null;
    this.preview = null;
    this.busy = false;
    this.optimize.close();
    await this.levels.close();
  }
}
