// The numeric vocabulary and pure codecs for the Floor's capture-store command.
// Device transport stays outside this file; the codec validates every value before it becomes a StoreEntry.

import type { UsbMap, UsbValue } from "../usb/types";
import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type { StoreEntry } from "../../../shared/types/floorCapture";

export const STORE_COMMAND = 0x13;
const STORE_ARM_WRITES = 0x48;
export const STORE_ARM_MAGIC = 0x57524954;
export const STORE_PAGE = 16;

export type StoreOperation =
  "INFO" | "LIST" | "BEGIN" | "PUT" | "COMMIT" | "ABORT" | "DELETE" | "READ" | "SELECT" | "ARM";
const OPERATIONS: Readonly<Record<StoreOperation, number>> = {
  INFO: 0,
  LIST: 1,
  BEGIN: 2,
  PUT: 3,
  COMMIT: 4,
  ABORT: 5,
  DELETE: 6,
  READ: 7,
  SELECT: 9,
  ARM: STORE_ARM_WRITES,
};

export interface StoreInfo {
  format: number | null;
  slots: number;
  fileMax: number;
  putMax: number;
  mounted: boolean;
  blank: boolean;
  free: number;
  armed: boolean;
}

export interface StoreListPage {
  total: number;
  entries: readonly StoreEntry[];
}

export type StoreDecodeResult<T> = { ok: true; value: T } | { ok: false; reason: string };

/** Reads a numeric or text-keyed reply field from the MessagePort map. */
export function storeField(map: UsbMap, number: number, name: string): UsbValue | undefined {
  const numeric = map.get(number);
  return numeric === undefined ? map.get(name) : numeric;
}

/** Encodes only the request keys of one capture-store operation. */
export function encodeStoreRequest(operation: StoreOperation, fields: Readonly<Record<number, UsbValue>> = {}): UsbMap {
  const out: UsbMap = new Map();
  out.set(1, OPERATIONS[operation]);
  for (const [key, value] of Object.entries(fields)) out.set(Number(key), value);
  return out;
}

/** Validates the always-needed INFO words; partial stores never become usable. */
export function decodeStoreInfo(value: unknown): StoreDecodeResult<StoreInfo> {
  if (!(value instanceof Map)) return { ok: false, reason: "The Floor's capture-store state could not be read." };
  const map = value as UsbMap;
  const format = storeField(map, 1, "fmt");
  const slots = storeField(map, 2, "n");
  const fileMax = storeField(map, 3, "file_max");
  const putMax = storeField(map, 4, "put_max");
  const mounted = storeField(map, 5, "mounted");
  const free = storeField(map, 6, "free");
  const armed = storeField(map, 14, "armed");
  const idle = storeField(map, 35, "idle_st");
  const mountedFlag = boolFlag(mounted);
  const armedFlag = boolFlag(armed);
  if (
    (format !== null && typeof format !== "number") ||
    typeof slots !== "number" ||
    typeof fileMax !== "number" ||
    typeof putMax !== "number" ||
    mountedFlag === null ||
    typeof free !== "number" ||
    armedFlag === null
  ) {
    return { ok: false, reason: "The Floor's capture-store state could not be read." };
  }
  const blank = mounted === 0 && typeof idle === "number" && (idle & 0xff) === 2;
  return {
    ok: true,
    value: { format, slots, fileMax, putMax, mounted: mountedFlag, blank, free, armed: armedFlag },
  };
}

/** Reads the 0/1 flag the Floor sends, while keeping boolean fixtures readable. */
function boolFlag(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 0) return false;
  if (value === 1) return true;
  return null;
}

/** Maps the editor's version name to the firmware store kind and layer byte. */
export function storeKindOf(version: CaptureKind): { kind: number; layers: number } | null {
  if (version === "full") return { kind: 1, layers: 0 };
  if (version === "original") return { kind: 2, layers: 0 };
  if (version === "light16") return { kind: 2, layers: 16 };
  if (version === "light14") return { kind: 2, layers: 14 };
  if (version === "pedal") return { kind: 3, layers: 0 };
  return null;
}

/** Decodes one LIST page and returns no partial list on an invalid entry. */
export function decodeStoreList(value: unknown): StoreDecodeResult<StoreListPage> {
  if (!(value instanceof Map)) return { ok: false, reason: "The Floor's capture list could not be read." };
  const map = value as UsbMap;
  const total = storeField(map, 1, "total");
  const raw = storeField(map, 2, "entries");
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0 || !Array.isArray(raw)) {
    return { ok: false, reason: "The Floor's capture list could not be read." };
  }
  const entries: StoreEntry[] = [];
  for (const item of raw) {
    const entry = decodeStoreEntry(item);
    if (!entry) return { ok: false, reason: "The Floor's capture list could not be read." };
    entries.push(entry);
  }
  return { ok: true, value: { total, entries } };
}

/** Decodes a LIST row's kind, layer byte, name and content identity. */
function decodeStoreEntry(value: UsbValue | undefined): StoreEntry | null {
  if (!(value instanceof Map)) return null;
  const map = value as UsbMap;
  const number = storeField(map, 11, "idx");
  const kindWord = storeField(map, 5, "kind");
  const name = storeField(map, 8, "name");
  const identity = storeField(map, 9, "cid");
  const length = storeField(map, 6, "length");
  const crc = storeField(map, 7, "crc");
  const state = storeField(map, 16, "state");
  if (typeof number !== "number" || number < 1 || number > 128 || typeof kindWord !== "number") return null;
  if (typeof name !== "string" && !(name instanceof Uint8Array)) return null;
  if (!(identity instanceof Uint8Array) || identity.length === 0) return null;
  const decodedName = typeof name === "string" ? name : new TextDecoder().decode(name);
  const layers = (kindWord >> 8) & 0xff;
  const kind = captureKindOf(kindWord & 0xff, layers);
  if (!kind) return null;
  return {
    number,
    kind,
    name: decodedName,
    identity: unsignedHex(identity),
    ...(typeof length === "number" && length > 0 ? { length } : {}),
    ...(typeof crc === "number" ? { crc: crc >>> 0 } : {}),
    ...(state === 1 ? { damaged: true } : {}),
  };
}

/** Reads a kind/layer pair into an editor version name, rejecting unknown kinds. */
function captureKindOf(kind: number, layers: number): CaptureKind | null {
  if (kind === 1) return "full";
  if (kind === 3) return "pedal";
  if (kind !== 2) return null;
  if (layers === 0) return "original";
  if (layers === 16) return "light16";
  if (layers === 14) return "light14";
  return null;
}

/** Encodes an identity as lower-case hex without depending on Buffer. */
function unsignedHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
