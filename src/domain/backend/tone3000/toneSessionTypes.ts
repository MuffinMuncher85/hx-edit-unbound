// The TONE3000 session's public status, adapter and option shapes.

import type { UnknownRecord } from "../catalog/catalogRecord";
import type { ToneBrowserOpener, ToneClient } from "./client";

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
