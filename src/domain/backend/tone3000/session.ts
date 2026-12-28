// The TONE3000 selection state machine from tone_session.py, with injected network, browser,
// library and converter adapters. One selection runs at a time; status is a JSON-safe snapshot.

import { isRecord, type UnknownRecord } from '../catalog/catalogRecord';
import { modeTag } from '../library/names';
import type { ToneBrowserOpener, ToneClient, ToneSelection } from './client';
import { ToneError, toneErrorMessage } from './errors';
import {
  prepareModelName,
  publishableKeyProblem,
  readSelectionResult,
  selectA2Model,
  validateDownloadedNam,
  type SelectedModel,
} from './models';

export interface ToneStatus {
  [key: string]: unknown;
  running: boolean;
  done: boolean;
  text: string;
  error: string;
  cancelled: boolean;
  tone_id: number | null;
  tone_name: string;
  model_id: number | null;
  model_name: string;
  identity: string;
}

export interface ToneCaptureDetails {
  name: string;
  gear: string | null;
  source: string;
}

export interface ToneAddedCapture {
  identity: string;
  isNew: boolean;
}

export interface ToneLibraryAdapter {
  addData(
    data: Uint8Array,
    fileName: string,
    details: ToneCaptureDetails,
  ): ToneAddedCapture | Promise<ToneAddedCapture>;
  registerPayload(identity: string, wav: Uint8Array): void | Promise<void>;
  remove(identity: string): void | Promise<void>;
}

export interface ToneConverter {
  convert(data: Uint8Array, fileName: string): Uint8Array | Promise<Uint8Array>;
}

export interface ToneTrainedCapture {
  data: Uint8Array;
  fileName: string;
}

export type ToneTrainer = (
  capture: Uint8Array,
  fileName: string,
  mode: string,
) => ToneTrainedCapture | null | Promise<ToneTrainedCapture | null>;

export interface ToneLinkMemory {
  remember(modelId: number, url: string): void | boolean | Promise<void | boolean>;
}

export interface ToneSessionOptions {
  client: ToneClient;
  library: ToneLibraryAdapter;
  converter: ToneConverter;
  readPublishableKey?: () => string;
  keyLocation?: string;
  openBrowser?: ToneBrowserOpener;
  prepare?: (model: UnknownRecord, token: string) => Uint8Array | Promise<Uint8Array>;
  mode?: string;
  train?: ToneTrainer;
  links?: ToneLinkMemory;
}

interface RunState {
  identity: string;
  rollback: string | null;
}

const MISSING_KEY = 'No TONE3000 Publishable Key is saved. Open the TONE3000 window in the app '
  + 'and save its Publishable Key (it starts with t3k_pub_).';

/** tone_session.ToneSession._blank: the status before, and after, a selection. */
export function emptyToneStatus(): ToneStatus {
  return {
    running: false,
    done: false,
    text: '',
    error: '',
    cancelled: false,
    tone_id: null,
    tone_name: '',
    model_id: null,
    model_name: '',
    identity: '',
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

async function waitForTask(task: Promise<void> | null, timeoutMs?: number): Promise<void> {
  if (!task) return;
  if (timeoutMs === undefined) {
    await task;
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      task,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function readClientSelection(value: unknown): { toneId: number; token: string } {
  if (!isRecord(value)) throw new ToneError('TONE3000 did not return a selected tone.');
  return readSelectionResult([value['toneId'], value['token']]);
}

function lookupParts(found: unknown): { tone: UnknownRecord; models: unknown[] } {
  if (!isRecord(found)) throw new ToneError('TONE3000 returned an invalid tone.');
  return {
    tone: isRecord(found['tone']) ? found['tone'] : {},
    models: Array.isArray(found['models']) ? found['models'] : [],
  };
}

function selectLookupModel(found: unknown, toneId: number): SelectedModel {
  const { tone, models } = lookupParts(found);
  return selectA2Model(tone, models, toneId);
}

export class ToneSession {
  private readonly client: ToneClient;
  private readonly library: ToneLibraryAdapter;
  private readonly converter: ToneConverter;
  private readonly readKey: () => string;
  private readonly keyLocation: string;
  private readonly openBrowser: ToneBrowserOpener;
  private readonly prepare?: (model: UnknownRecord, token: string) => Uint8Array | Promise<Uint8Array>;
  private readonly mode: string;
  private readonly train?: ToneTrainer;
  private readonly links?: ToneLinkMemory;
  private current: ToneStatus = emptyToneStatus();
  private controller: AbortController | null = null;
  private task: Promise<void> | null = null;
  private closed = false;

  constructor(options: ToneSessionOptions) {
    this.client = options.client;
    this.library = options.library;
    this.converter = options.converter;
    this.readKey = options.readPublishableKey ?? (() => '');
    this.keyLocation = options.keyLocation ?? 'the TONE3000 window';
    this.openBrowser = options.openBrowser ?? (() => false);
    this.prepare = options.prepare;
    this.mode = options.mode ?? 'original';
    this.train = options.train;
    this.links = options.links;
  }

  /** A JSON-serialisable copy; changing it never changes the session's state. */
  get status(): ToneStatus {
    return { ...this.current };
  }

  /** Start one selection; false when running, closed, or the Publishable Key is unusable. */
  choose(): boolean {
    if (this.closed || this.current.running) return false;
    let clientId: string;
    try {
      clientId = this.requireKey();
    } catch (error) {
      if (this.closed) return false;
      this.current = { ...emptyToneStatus(), done: true, error: toneErrorMessage(error) };
      return false;
    }
    if (this.closed || this.current.running) return false;
    const controller = new AbortController();
    this.controller = controller;
    this.current = {
      ...emptyToneStatus(),
      running: true,
      text: 'Opening the TONE3000 catalog in your browser...',
    };
    const task = this.execute(clientId, controller.signal);
    this.task = task;
    void task.finally(() => {
      if (this.task === task) this.task = null;
    });
    return true;
  }

  /** Ask the selection to stop; a waiting browser callback notices through its AbortSignal. */
  cancel(): void {
    this.controller?.abort();
    if (this.current.running) this.set({ text: 'Cancelling...' });
  }

  /** Cancel and wait up to timeoutMs; a blocked download or trainer may outlive the close. */
  async close(timeoutMs = 2000): Promise<void> {
    this.closed = true;
    this.cancel();
    await waitForTask(this.task, timeoutMs);
  }

  async dispose(): Promise<void> {
    await this.close();
  }

  /** Wait for the current selection, then return its status snapshot. */
  async wait(timeoutMs?: number): Promise<ToneStatus> {
    await waitForTask(this.task, timeoutMs);
    return this.status;
  }

  private requireKey(): string {
    const raw = this.readKey();
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) throw new ToneError(MISSING_KEY);
    const problem = publishableKeyProblem(value, this.keyLocation);
    if (problem) throw new ToneError(problem);
    return value;
  }

  private set(fields: Partial<ToneStatus>): void {
    this.current = { ...this.current, ...fields };
  }

  private finish(options: { text?: string; error?: string; identity?: string; cancelled?: boolean }): void {
    const next = {
      ...this.current,
      running: false,
      done: true,
      cancelled: options.cancelled ?? false,
    };
    if (options.text !== undefined) next.text = options.text;
    if (options.error) next.error = options.error;
    if (options.identity !== undefined) next.identity = options.identity;
    this.current = next;
  }

  private finishCancelled(): void {
    this.finish({ cancelled: true, text: 'Cancelled.' });
  }

  private finishWithoutSelection(signal: AbortSignal): void {
    if (signal.aborted) {
      this.finishCancelled();
      return;
    }
    this.finish({ text: 'No tone was selected.' });
  }

  private profileName(selected: SelectedModel): string {
    const tag = modeTag(this.mode);
    return tag ? prepareModelName(selected.model, tag, selected.number) : selected.name;
  }

  private async downloadModel(model: UnknownRecord, url: string, token: string): Promise<unknown> {
    if (this.prepare) return await this.prepare(model, token);
    return await this.client.download(url, token);
  }

  private async execute(clientId: string, signal: AbortSignal): Promise<void> {
    const state: RunState = { identity: '', rollback: null };
    try {
      await this.runSelection(clientId, signal, state);
    } catch (error) {
      await this.rollback(state);
      this.finish({ error: toneErrorMessage(error) });
    }
  }

  private async runSelection(clientId: string, signal: AbortSignal, state: RunState): Promise<void> {
    if (signal.aborted) {
      this.finishCancelled();
      return;
    }
    const selection = await this.selectTone(clientId, signal);
    if (selection === null) {
      this.finishWithoutSelection(signal);
      return;
    }
    if (signal.aborted) {
      this.finishCancelled();
      return;
    }
    const chosen = readClientSelection(selection);
    this.set({ text: 'Loading the selected tone...', tone_id: chosen.toneId });
    const found: unknown = await this.client.getTone(chosen.toneId, chosen.token);
    const selected = selectLookupModel(found, chosen.toneId);
    const name = this.profileName(selected);
    this.set({
      text: `Downloading ${name}...`,
      tone_name: selected.toneName,
      model_id: selected.number,
      model_name: name,
    });
    const data = await this.downloadModel(selected.model, selected.url, chosen.token);
    if (signal.aborted) {
      this.finishCancelled();
      return;
    }
    const nam = validateDownloadedNam(data);
    await this.storeCapture(nam, name, selected, state);
    await this.convertAndRegister(nam, name, state);
    await this.rememberLink(selected.number, selected.source);
    this.finish({ text: `Added ${name} to the NAM library.`, identity: state.identity });
  }

  private async selectTone(clientId: string, signal: AbortSignal): Promise<ToneSelection | null> {
    try {
      return await this.client.select(clientId, signal, this.openBrowser);
    } catch (error) {
      if (signal.aborted && isAbortError(error)) return null;
      throw error;
    }
  }

  private async storeCapture(
    nam: Uint8Array,
    name: string,
    selected: SelectedModel,
    state: RunState,
  ): Promise<void> {
    this.set({ text: `Adding ${name} to the NAM library...` });
    const added = await this.library.addData(nam, `${name}.nam`, {
      name,
      gear: selected.gear || null,
      source: selected.source,
    });
    state.identity = added.identity;
    if (added.isNew) state.rollback = added.identity;
    this.set({ text: `Converting ${name} for the Floor...`, identity: state.identity });
  }

  private async prepareCapture(nam: Uint8Array, fileName: string, name: string): Promise<ToneTrainedCapture> {
    if (!modeTag(this.mode)) return { data: nam, fileName };
    if (!this.train) throw new ToneError('This conversion mode needs a trainer.');
    this.set({ text: `Training ${name} for the Floor...` });
    const trained = await this.train(nam, fileName, this.mode);
    if (trained === null) throw new ToneError('Conversion cancelled.');
    return trained;
  }

  private async convertCapture(capture: ToneTrainedCapture): Promise<Uint8Array> {
    if (!/\.nam$/i.test(capture.fileName)) return capture.data;
    return await this.converter.convert(capture.data, capture.fileName);
  }

  private async convertAndRegister(nam: Uint8Array, name: string, state: RunState): Promise<void> {
    const prepared = await this.prepareCapture(nam, `${name}.nam`, name);
    const wav = await this.convertCapture(prepared);
    await this.library.registerPayload(state.identity, wav);
    state.rollback = null;
  }

  private async rememberLink(modelId: number, source: string): Promise<void> {
    if (!this.links) return;
    try {
      await this.links.remember(modelId, source);
    } catch {
      // The link is a convenience; the capture has already been kept.
    }
  }

  private async rollback(state: RunState): Promise<void> {
    if (state.rollback === null) return;
    try {
      await this.library.remove(state.rollback);
      this.set({ identity: '' });
    } catch {
      // A failed removal keeps the identity so the UI can still find the kept capture.
    }
  }
}
