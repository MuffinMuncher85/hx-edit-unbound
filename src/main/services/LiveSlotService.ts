// The live session's User-IR slots and capture installs (live_slots.py): sync the unit's slot memory with
// the persistent library, answer the Library page's Floor actions and import dropped captures and IR WAVs.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { ServerMessage } from '../../shared/protocol/messages';
import { isRecord } from '../../domain/backend/catalog/catalogRecord';
import { putCaptureAction } from '../../domain/backend/live/liveBlockActions';
import {
  PREVIEW_SLOT,
  slotStateFields,
  type SlotStateFields,
} from '../../domain/backend/live/liveSlots';
import type {
  LiveHost,
  LiveLibraryAction,
  LiveSlotsPort,
} from '../../domain/backend/live/liveTypes';
import type { CatalogEntry } from '../../domain/backend/library';
import type { INamProcessor } from '../../domain/backend/nam';
import { clone } from '../../domain/backend/session/bytes';
import { prefsMessage, sessionMessage, stateMessage } from '../../domain/backend/session/messages';
import type { NamConverterPort, SessionBlock } from '../../domain/backend/session/types';
import type { ListenPlayer } from './LiveListenPlayer';
import type { LiveLibraryService } from './LiveLibraryService';
import { LiveOptimizeService } from './LiveOptimizeService';
import { clearAction, libraryAction, levelsAction } from './LiveSlotActions';
import { LiveSlotDevice, type SlotPayload, type SlotSnapshot } from './LiveSlotDevice';
import { importCaptureAction, importIrAction } from './LiveSlotImports';
import { LiveSlotPayloads } from './LiveSlotPayloads';

export type SlotPending =
  | { kind: 'load'; identity: string }
  | { kind: 'preview'; identity: string }
  | { kind: 'version'; identity: string; key: string };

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

interface SlotPrefs {
  levels: Record<string, unknown>;
}

const AUDITION_MODELS: ReadonlySet<string> = new Set([
  'HD2_AmpNAMLite',
  'HD2_AmpNAMPedal',
  'HD2_AmpNAMLite16',
  'HD2_AmpNAMLite14',
]);

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function loadPrefs(path: string): SlotPrefs {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (isRecord(parsed) && isRecord(parsed.levels)) return { levels: { ...parsed.levels } };
  } catch {
    // No saved preferences yet, or the file is not ours to read.
  }
  return { levels: {} };
}

export class LiveSlotService implements LiveSlotsPort {
  readonly host: LiveHost;
  readonly library: LiveLibraryService;
  readonly device: LiveSlotDevice;
  readonly payloads: LiveSlotPayloads;
  readonly optimize: LiveOptimizeService;
  pending: SlotPending | null = null;
  preview: SlotPreview | null = null;
  busy = false;
  error = '';
  page = '';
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
      workspace: join(dirname(options.library.repository.folder), 'workbench'),
      status: () => this.status(),
      emit: messages => this.host.push(...messages),
    });
    this.prefs = loadPrefs(this.prefsPath());
  }

  get synced(): boolean { return this.device.synced; }

  private prefsPath(): string {
    return join(dirname(this.library.repository.folder), 'workbench-prefs.json');
  }

  sync(): boolean {
    this.payloads.quickIndex();
    const ok = this.device.sync();
    this.error = this.device.error;
    return ok;
  }

  stateFields(): Record<string, unknown> {
    const entries = this.library.repository.entries();
    const icons = new Map<string, string>();
    for (const row of this.library.view().rows) icons.set(row.id, row.icon ?? '');
    const fields: SlotStateFields = slotStateFields({
      entries,
      names: this.device.names,
      iconFor: identity => icons.get(identity) ?? '',
      versionSlots: (identity, key) => this.payloads.versionSlots(identity, key, this.device.content),
    });
    return { ...fields };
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
    if (!block || !String(block.id ?? '').startsWith('block')) return false;
    const key = this.host.catalog.models?.[String(block.model)]?.key;
    return key === 'amp' || key === 'preamp';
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
    if (typeof identity !== 'string') return null;
    return this.library.repository.entries()[identity] ?? null;
  }

  captureName(identity: string): string {
    return this.payloads.nameFor(identity);
  }

  putCapture(block: SessionBlock, slot: number, symbol?: string): ServerMessage[] {
    return putCaptureAction(this.host, block, slot, symbol);
  }

  installPut(slot: number, payload: SlotPayload, put: () => ServerMessage[]): ServerMessage[] {
    const previous = this.device.slotSnapshot(slot);
    try {
      if (previous) this.device.clearSlot(slot);
      this.device.writeSlot(slot, payload);
      const result = put();
      if (result[0]?.type === 'notice') this.restoreSlot(slot, previous);
      return result;
    } catch (error) {
      this.restoreSlot(slot, previous);
      throw error;
    }
  }

  installSlot(slot: number, payload: SlotPayload): void {
    const previous = this.device.slotSnapshot(slot);
    try {
      if (previous) this.device.clearSlot(slot);
      this.device.writeSlot(slot, payload);
    } catch (error) {
      this.restoreSlot(slot, previous);
      throw error;
    }
  }

  private restoreSlot(slot: number, previous: SlotSnapshot | null): void {
    this.device.restoreSlot(slot, previous);
    this.device.syncQuietly();
  }

  failure(error: unknown): ServerMessage[] {
    const text = errorText(error);
    this.sync();
    this.applyState();
    this.error = text;
    return this.notice(text);
  }

  notice(text: string): ServerMessage[] {
    return this.host.notice(text);
  }

  stateMessage(): ServerMessage[] {
    return [stateMessage(clone(this.host.state))];
  }

  sessionStatus(): ServerMessage[] {
    return [sessionMessage('status', this.status())];
  }

  libraryMessages(): ServerMessage[] {
    return this.library.messages();
  }

  status(): Record<string, unknown> {
    const block = this.selectedBlock();
    return {
      navigation: true,
      can_install: this.canPut(),
      can_audition: this.canAudition(),
      busy: this.busy,
      trial: this.preview ? { name: this.preview.name } : null,
      replace: this.replaceList(),
      ...this.optimize.statusFields(),
      levelPage: this.page === 'level',
      text: this.error || this.device.error || '',
      block_model: block && typeof block.model === 'string' ? block.model : '',
      block_slot: block && typeof block.slot === 'number' ? block.slot : null,
      level: null,
    };
  }

  private replaceList(): unknown[] {
    if (!this.pending) return [];
    if (this.pending.kind === 'preview' && this.device.occupied(PREVIEW_SLOT)) {
      return [[PREVIEW_SLOT, this.device.nameOf(PREVIEW_SLOT) ?? '']];
    }
    if (this.freeSlots().length > 0) return [];
    return this.device.slots()
      .filter(([slot]) => slot < PREVIEW_SLOT)
      .map(([slot, name]) => [slot, name, []]);
  }

  endPreview(): ServerMessage[] {
    const preview = this.preview;
    this.preview = null;
    if (!preview) return [];
    const messages: ServerMessage[] = [];
    const block = this.host.state.blocks
      .find(item => item.dsp === preview.dsp && item.id === preview.id) ?? null;
    if (block && typeof preview.slot === 'number') {
      try {
        messages.push(...putCaptureAction(this.host, block, preview.slot));
      } catch (error) {
        messages.push(...this.notice(`Could not put the block back: ${errorText(error)}`));
      }
    }
    try {
      if (this.device.nameOf(PREVIEW_SLOT) === preview.name) {
        this.device.clearSlot(PREVIEW_SLOT);
      }
    } catch (error) {
      messages.push(...this.notice(`Could not clear preview slot 128: ${errorText(error)}`));
    }
    this.sync();
    this.applyState();
    return messages;
  }

  handle(action: LiveLibraryAction, value: unknown): ServerMessage[] | Promise<ServerMessage[]> {
    if (action === 'levels') return levelsAction(this, value);
    if (action === 'library') return libraryAction(this, value);
    if (action === 'clear') return clearAction(this, value);
    if (action === 'prefs') return this.handlePrefs(value);
    return this.notice('That library action is not available.');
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

  private handlePrefs(value: unknown): ServerMessage[] {
    if (!isRecord(value) || !isRecord(value.levels)) return [];
    this.prefs = { levels: clone(value.levels) as Record<string, unknown> };
    try {
      const target = this.prefsPath();
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, JSON.stringify(this.prefs), 'utf8');
    } catch {
      // The preferences are a convenience; the Floor does not depend on them.
    }
    return [];
  }

  close(): void {
    this.pending = null;
    this.preview = null;
    this.busy = false;
    this.optimize.close();
  }
}
