// LiveSessionService: the Floor's own preset read, edited and written back, in the page's shape.

import type { ServerMessage } from '../../../shared/protocol/messages';
import { isRecord } from '../catalog/catalogRecord';
import {
  decode,
  encode,
} from '../helix/helixBlob';
import {
  snapshotIndex,
  snapshotNames,
  snapshotTempos,
  tempo,
} from '../helix/helixSnapshots';
import type { WireMap } from '../helix/wireTypes';
import { clone } from '../session/bytes';
import { dspMessage, stateMessage } from '../session/messages';
import { SessionBase } from '../session/sessionBase';
import type {
  DemoLibraryView,
  SessionBlock,
  SessionCatalog,
  SnapshotValueRecord,
} from '../session/types';
import { sleepSeconds as waitSeconds } from '../usb/binary';
import { PRODUCTS } from '../usb/constants';
import type { CurrentPreset } from '../usb/editor';
import {
  addBlockAction,
  modelBlockAction,
  moveBlockAction,
  removeBlockAction,
  setBlockValueAction,
} from './liveBlockActions';
import { withAssignments } from './liveAssignments';
import { deviceBlocks as readDeviceBlocks, deviceSnapshots as readDeviceSnapshots, topologyWord } from './liveBlobRead';
import { importDocument, presetDocument, type LivePresetDocument } from './liveDocuments';
import { deviceStatus as readDeviceStatus } from './liveDeviceStatus';
import { liveNativeHost } from './liveNativeWiring';
import {
  buildModelContext,
} from './liveModels';
import { renameAction } from './liveNameActions';
import { attachSlotState, portAction } from './livePortActions';
import {
  historyStep,
  presetAction,
  saveAction,
  setlistAction,
} from './livePresetActions';
import { symbolTable, textKeys } from './liveResources';
import {
  endpointAction,
  moveSplitAction,
  routeAction,
  splitTypeAction,
} from './liveRoutingActions';
import {
  snapValueAction,
  snapshotAction,
  tempoAction,
} from './liveSnapshotActions';
import type {
  LiveClock,
  LiveDeferredPorts,
  LiveDeviceStatus,
  LiveEditor,
  LiveHost,
  LiveLooking,
  LiveModelContext,
  LiveNativeHost,
  LivePresetRename,
  LivePresetState,
  LiveSessionOptions,
} from './liveTypes';

const DEFAULT_CLOCK: LiveClock = {
  nowSeconds: () => Date.now() / 1000,
  sleepSeconds: seconds => waitSeconds(seconds),
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  return left.every((byte, index) => byte === right[index]);
}

export class LiveSessionService extends SessionBase implements LiveHost {
  readonly kind = 'live' as const;
  declare state: LivePresetState;
  editor: LiveEditor;
  models: LiveModelContext;
  readonly ports: LiveDeferredPorts;
  readonly clock: LiveClock;
  magic = '';
  sections: WireMap = new Map();
  blob: Uint8Array = new Uint8Array(0);
  currentPreset: CurrentPreset = { setlist: 0, preset: 0, name: '', modified: false };
  presetRename: LivePresetRename | null = null;
  setlistNames: string[] | null = null;
  looking: LiveLooking | null = null;
  undoBlobs: Uint8Array[] = [];
  redoBlobs: Uint8Array[] = [];
  nativeExportError: string | null = null;
  readonly trace: (message: string) => void;
  private readonly modelName: string;

  constructor(catalog: SessionCatalog, options: LiveSessionOptions) {
    super(catalog, options);
    this.editor = options.editor;
    this.clock = options.clock ?? DEFAULT_CLOCK;
    this.trace = options.trace ?? (() => undefined);
    this.ports = withAssignments(this, options.ports);
    this.editor.port?.startHeartbeat?.();
    this.modelName = PRODUCTS[this.editor.port?.link?.product ?? -1] ?? '';
    this.models = buildModelContext(catalog, this.resolveTable(options), options.defaults ?? {});
    this.reload();
  }

  private resolveTable(options: LiveSessionOptions): ReturnType<typeof symbolTable> {
    let identity: unknown = null;
    try {
      identity = textKeys(this.editor.info());
    } catch (error) {
      this.trace(`floor live: no identify reply (${errorText(error)})`);
    }
    return symbolTable(options.symbolEntries, identity);
  }

  reload(): ServerMessage[] {
    this.looking = null;
    this.currentPreset = this.editor.current();
    this.adopt(this.editor.editBuffer());
    return this.messages();
  }

  adopt(blob: Uint8Array): void {
    this.ports.assignments?.forget?.();
    const decoded = decode(blob);
    this.magic = decoded.magic;
    this.sections = decoded.sections;
    this.blob = blob;
    this.state = this.deviceState();
    this.snapshotValues = this.deviceSnapshots(this.state.blocks);
    const selected = this.findBlock(this.state.selected);
    const first = selected ?? this.state.blocks.find(block => String(block.id).startsWith('block')) ?? null;
    this.state.selected = first ? { dsp: first.dsp, id: first.id } : null;
    this.syncSelected();
  }

  override syncSelected(): void {
    super.syncSelected();
    this.ports.assignments?.applyToState?.();
  }

  deviceSnapshots(blocks: SessionBlock[]): SnapshotValueRecord[] {
    return readDeviceSnapshots(this.models, this.sections, this.state.snapshots, blocks);
  }

  deviceBlocks(): SessionBlock[] {
    return readDeviceBlocks(this.models, this.sections);
  }

  commitBlob(previous?: Uint8Array): void {
    const blob = encode(this.magic, this.sections, this.blob);
    this.editor.setEditBuffer(blob, 0.4);
    if (previous !== undefined && !bytesEqual(previous, blob)) {
      this.undoBlobs.push(previous);
      if (this.undoBlobs.length > 40) this.undoBlobs.splice(0, this.undoBlobs.length - 40);
      this.redoBlobs.length = 0;
    }
    this.blob = blob;
    this.currentPreset.modified = true;
    this.state.undoAt = this.undoBlobs.length;
    this.state.redo = this.redoBlobs.length > 0;
  }

  refresh(): void {
    this.snapshotValues = this.deviceSnapshots(this.state.blocks);
    this.syncSelected();
  }

  applyBlob(blob: Uint8Array): ServerMessage[] {
    this.editor.setEditBuffer(blob, 0.4);
    this.undoBlobs.length = 0;
    this.redoBlobs.length = 0;
    this.adopt(blob);
    this.currentPreset.modified = true;
    return this.messages();
  }

  private deviceState(): LivePresetState {
    const setlist = this.currentPreset.setlist;
    const names = this.editor.presetNames(setlist).filter(name => name);
    const number = this.currentPreset.preset;
    const name = this.currentPreset.name || (number < names.length ? names[number] ?? '' : '');
    if (name && number < names.length) names[number] = name;
    const named = snapshotNames(this.sections);
    const snapshots = named.length > 0 ? named : ['SNAPSHOT 1'];
    const snapshot = Math.min(snapshotIndex(this.sections), snapshots.length - 1);
    const state: LivePresetState = {
      blocks: this.deviceBlocks(),
      selected: null,
      values: {},
      preset: { setlist, number, name },
      presets: names,
      snapshots,
      snapshot,
      tempo: tempo(this.sections) || (snapshotTempos(this.sections)[0] ?? 0) || 120.0,
      topology: [topologyWord(this.sections, 0), topologyWord(this.sections, 1)],
      captures: [],
      irs: [],
      versionCaptures: [],
      undoAt: this.undoBlobs.length,
      redo: this.redoBlobs.length > 0,
      presetRenameReady: true,
      presetRename: this.presetRename ? { ...this.presetRename } : null,
      looking: this.looking ? clone(this.looking) : null,
    };
    attachSlotState(this, state); this.attachSetlists(state);
    return state;
  }

  private attachSetlists(state: LivePresetState): void {
    if (this.setlistNames === null) {
      try {
        this.setlistNames = this.editor.setlistNames();
      } catch {
        this.setlistNames = [];
      }
    }
    if (this.setlistNames.length === 0) return;
    state.setlists = {
      names: [...this.setlistNames],
      shown: this.looking ? this.looking.setlist : this.currentPreset.setlist,
    };
  }

  override bootMessages(): ServerMessage[] {
    const messages = super.bootMessages().map(message =>
      message.type === 'options'
        ? { ...message, options: { ...message.options, level: true } }
        : message);
    return [...messages, ...(this.ports.library?.bootMessages?.() ?? []), ...(this.ports.bootMessages?.() ?? [])];
  }

  override messages(): ServerMessage[] {
    this.state.topology = [topologyWord(this.sections, 0), topologyWord(this.sections, 1)];
    return [stateMessage(clone(this.state)), dspMessage(this.dspState())];
  }

  override libraryView(): DemoLibraryView {
    return this.ports.library?.view?.() ?? super.libraryView();
  }

  override changeLook(value: unknown): ServerMessage[] {
    const answer = super.changeLook(value);
    if (answer[0]?.type !== 'look') return answer;
    try {
      this.ports.settings?.save(this.settings);
    } catch (error) {
      this.trace(`floor look: could not keep the look settings (${errorText(error)})`);
    }
    try {
      return [...answer, ...(this.ports.floor?.messages?.(true) ?? [])];
    } catch (error) {
      this.trace(`floor look: could not read the Floor look state (${errorText(error)})`);
      return answer;
    }
  }

  protected override handleRequest(request: unknown): ServerMessage[] | Promise<ServerMessage[]> {
    if (!isRecord(request) || typeof request.name !== 'string') return this.notice('Invalid request.');
    const answer = this.liveAction(request.name, request.value);
    return answer === undefined ? super.handleRequest(request) : answer;
  }

  private liveAction(name: string, value: unknown): ServerMessage[] | Promise<ServerMessage[]> | undefined {
    return this.blockGroup(name, value)
      ?? this.routingGroup(name, value)
      ?? this.snapshotGroup(name, value)
      ?? this.presetGroup(name, value)
      ?? portAction(this, name, value);
  }

  private blockGroup(name: string, value: unknown): ServerMessage[] | undefined {
    if (name === 'add') return addBlockAction(this, value);
    if (name === 'move') return moveBlockAction(this, value);
    if (name === 'set') return this.setRequest(value);
    if (name === 'model') {
      const block = this.findBlock(value);
      return block ? modelBlockAction(this, block, value) : this.notice('The block is not in the unit’s preset.');
    }
    if (name === 'remove') {
      const block = this.findBlock(value);
      return block ? removeBlockAction(this, block) : this.notice('The block is not in the unit’s preset.');
    }
    return undefined;
  }

  private setRequest(value: unknown): ServerMessage[] {
    const block = this.findBlock(value);
    if (!block) return this.notice('The block is not in the unit’s preset.');
    const selected = this.state.selected;
    if (!selected || selected.dsp !== block.dsp || selected.id !== block.id) {
      return this.notice('Select the block before editing its parameters.');
    }
    return setBlockValueAction(this, block, value);
  }

  private routingGroup(name: string, value: unknown): ServerMessage[] | undefined {
    if (name === 'tempo') return tempoAction(this, value);
    if (name === 'endpoint') return endpointAction(this, value);
    if (name === 'route') return routeAction(this, value);
    if (name === 'splitType') return splitTypeAction(this, value);
    if (name === 'moveSplit') return moveSplitAction(this, value);
    return undefined;
  }

  private snapshotGroup(name: string, value: unknown): ServerMessage[] | undefined {
    if (name === 'snapshot') return snapshotAction(this, value);
    if (name === 'rename') return renameAction(this, value);
    if (name === 'snapValue') {
      const block = this.findBlock(value);
      return block ? snapValueAction(this, block, value) : this.notice('The block is not in the unit’s preset.');
    }
    return undefined;
  }

  private presetGroup(name: string, value: unknown): ServerMessage[] | undefined {
    if (name === 'setlist') return setlistAction(this, value);
    if (name === 'preset') return presetAction(this, value);
    if (name === 'save') return saveAction(this, value);
    if (name === 'undo' || name === 'redo') return historyStep(this, name === 'undo');
    if (name === 'reload') {
      this.undoBlobs.length = 0;
      this.redoBlobs.length = 0;
      return this.reload();
    }
    return undefined;
  }

  presetDocument(): LivePresetDocument {
    return presetDocument(this);
  }

  importDocument(document: unknown): ServerMessage[] {
    return importDocument(this, document);
  }

  private nativeHost(): LiveNativeHost {
    return liveNativeHost(this);
  }

  importNativeData(data: Uint8Array, filename: string): ServerMessage[] | Promise<ServerMessage[]> {
    if (!filename.toLowerCase().endsWith('.hlx')) {
      return this.notice('The live session imports .hlx presets; .hls and .hlb containers remain in the demo.');
    }
    if (!this.ports.native) return this.notice('The .hlx importer is not available in this live session yet.');
    return this.ports.native.importNative(data, filename, this.nativeHost());
  }

  async exportNativeData(suffix = '.hls'): Promise<[string, Uint8Array] | null> {
    if (!this.ports.native) return null;
    return this.ports.native.exportNative(suffix, this.nativeHost());
  }

  deviceStatus(): LiveDeviceStatus {
    return readDeviceStatus(this, this.modelName);
  }

  close(): void {
    this.editor.port?.stopHeartbeat?.();
    try {
      this.editor.close();
    } catch {
      // The USB link may already be gone; closing is best effort.
    }
  }

  override dispose(): void {
    this.close();
    super.dispose();
  }
}
