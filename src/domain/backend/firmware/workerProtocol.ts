// Runtime-validated firmware-operation requests between Main and the exclusive USB worker.
// Worker payloads describe intent and context; they never expose arbitrary protocol commands to the renderer.

import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type { DeviceOperationTarget } from "../../../shared/types/firmwareOperation";
import { isRecord } from "../catalog/catalogRecord";

type CaptureStoreAction = "info" | "list" | "read" | "upload" | "replace" | "delete" | "preview" | "end-preview";
type SettingsAction = "read" | "change";

/** Values accepted from a setting control, before the firmware's own validation. */
type SettingScalar = string | number | boolean;

export interface CaptureStoreWorkerParams {
  action: CaptureStoreAction;
  kind?: CaptureKind;
  number?: number;
  name?: string;
  data?: Uint8Array;
  expectedIdentity?: string;
}

export interface SettingsWorkerParams {
  action: SettingsAction;
  settingId?: string;
  value?: SettingScalar;
  expectedValue?: SettingScalar;
}

export interface MetronomeWorkerParams {
  action: "read" | "change";
  presetId: string;
  loadContext: string;
  beats?: number;
  accent?: boolean;
  expectedValue?: string;
}

interface WorkerBase {
  id: number;
  operationId?: number;
  target?: DeviceOperationTarget;
}

/** A capability request has no target because it creates the current connection's capability record. */
interface CapabilitiesWorkerRequest extends WorkerBase {
  method: "capabilities";
}

/** A store operation always names a concrete capture/firmware action. */
interface CaptureStoreWorkerRequest extends WorkerBase {
  method: "capture-store";
  params: CaptureStoreWorkerParams;
}

/** A settings operation carries the observed value for a compare-before-write change. */
interface SettingsWorkerRequest extends WorkerBase {
  method: "settings";
  params: SettingsWorkerParams;
}

/** A metronome request is bound to a preset identity and load context. */
interface MetronomeWorkerRequest extends WorkerBase {
  method: "metronome";
  params: MetronomeWorkerParams;
}

export type FirmwareWorkerRequest =
  CapabilitiesWorkerRequest | CaptureStoreWorkerRequest | SettingsWorkerRequest | MetronomeWorkerRequest;

/** The worker's response mirrors the request id and never invents success for an unknown result. */
export type FirmwareWorkerResponse =
  | {
      id: number;
      ok: true;
      result: "confirmed" | "unchanged" | "refused" | "unknown" | "cancelled";
      value?: unknown;
      detail?: string;
    }
  | { id: number; ok: false; error: { code: string; message: string } };

const CAPTURE_ACTIONS: readonly CaptureStoreAction[] = [
  "info",
  "list",
  "read",
  "upload",
  "replace",
  "delete",
  "preview",
  "end-preview",
];
const CAPTURE_KINDS = ["original", "light16", "light14", "pedal", "full"];
const SETTINGS_ACTIONS: readonly SettingsAction[] = ["read", "change"];

/** Checks a positive integer identifier. */
function validId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Checks an optional non-empty context string. */
function optionalText(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === "string" && value.length > 0);
}

/** Checks one optional range-limited capture-store number. */
function optionalNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 128);
}

/** Validates a capture-store parameter object. */
function parseCaptureParams(value: unknown): CaptureStoreWorkerParams | null {
  if (!isRecord(value) || !CAPTURE_ACTIONS.includes(value.action as CaptureStoreAction)) return null;
  if (value.kind !== undefined && !CAPTURE_KINDS.includes(value.kind as string)) return null;
  if (!optionalNumber(value.number) || !optionalText(value.name) || !optionalText(value.expectedIdentity)) return null;
  if (value.data !== undefined && !(value.data instanceof Uint8Array)) return null;
  if ((value.action === "upload" || value.action === "replace") && !(value.data instanceof Uint8Array)) return null;
  if (value.action === "replace" && value.number === undefined) return null;
  return {
    action: value.action as CaptureStoreAction,
    ...(value.kind === undefined ? {} : { kind: value.kind as CaptureKind }),
    ...(value.number === undefined ? {} : { number: value.number as number }),
    ...(value.name === undefined ? {} : { name: value.name as string }),
    ...(value.data instanceof Uint8Array ? { data: value.data } : {}),
    ...(value.expectedIdentity === undefined ? {} : { expectedIdentity: value.expectedIdentity as string }),
  };
}

/** Validates settings parameters without inventing a default for an absent row value. */
function parseSettingsParams(value: unknown): SettingsWorkerParams | null {
  if (!isRecord(value) || !SETTINGS_ACTIONS.includes(value.action as SettingsAction)) return null;
  if (!optionalText(value.settingId)) return null;
  if (
    value.action === "change" &&
    (typeof value.settingId !== "string" || value.value === undefined || value.expectedValue === undefined)
  )
    return null;
  if (value.value !== undefined && !isSettingScalar(value.value)) return null;
  if (value.expectedValue !== undefined && !isSettingScalar(value.expectedValue)) return null;
  return {
    action: value.action as SettingsAction,
    ...(value.settingId === undefined ? {} : { settingId: value.settingId as string }),
    ...(value.value === undefined ? {} : { value: value.value as SettingScalar }),
    ...(value.expectedValue === undefined ? {} : { expectedValue: value.expectedValue as SettingScalar }),
  };
}

/** Allows only the scalar kinds settings forms use. */
function isSettingScalar(value: unknown): value is SettingScalar {
  return (
    typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))
  );
}

/** Validates metronome parameters and their mandatory preset/load context. */
function parseMetronomeParams(value: unknown): MetronomeWorkerParams | null {
  if (!isRecord(value) || (value.action !== "read" && value.action !== "change")) return null;
  if (
    typeof value.presetId !== "string" ||
    !value.presetId ||
    typeof value.loadContext !== "string" ||
    !value.loadContext
  )
    return null;
  if (!optionalText(value.expectedValue)) return null;
  if (
    value.beats !== undefined &&
    (!Number.isInteger(value.beats) || (value.beats as number) < 2 || (value.beats as number) > 12)
  )
    return null;
  if (value.accent !== undefined && typeof value.accent !== "boolean") return null;
  return {
    action: value.action,
    presetId: value.presetId,
    loadContext: value.loadContext,
    ...(value.beats === undefined ? {} : { beats: value.beats as number }),
    ...(value.accent === undefined ? {} : { accent: value.accent as boolean }),
    ...(value.expectedValue === undefined ? {} : { expectedValue: value.expectedValue as string }),
  };
}

/** Parses one Main-to-worker request, returning null instead of accepting a partial payload. */
export function parseFirmwareWorkerRequest(value: unknown): FirmwareWorkerRequest | null {
  if (!isRecord(value) || !validId(value.id) || typeof value.method !== "string") return null;
  if (value.operationId !== undefined && !validId(value.operationId)) return null;
  const base = { id: value.id, ...(value.operationId === undefined ? {} : { operationId: value.operationId }) };
  if (value.method === "capabilities") return { ...base, method: "capabilities" };
  if (value.method === "capture-store") {
    const params = parseCaptureParams(value.params);
    return params === null ? null : { ...base, method: "capture-store", params };
  }
  if (value.method === "settings") {
    const params = parseSettingsParams(value.params);
    return params === null ? null : { ...base, method: "settings", params };
  }
  if (value.method === "metronome") {
    const params = parseMetronomeParams(value.params);
    return params === null ? null : { ...base, method: "metronome", params };
  }
  return null;
}
