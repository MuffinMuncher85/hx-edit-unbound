// The numeric vocabulary and pure codecs for the Floor's capture-store command.
// Device transport stays outside this file; the codec validates every value before it becomes a StoreEntry.

import type { UsbMap, UsbValue } from "../usb/types";
import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type {
  CaptureStoreInfo,
  StoreOpaqueValue,
  StoreEntry,
  StoreVersionEntry,
  StoreVersionRegionInfo,
} from "../../../shared/types/floorCapture";
import { inspectPayload } from "../live/floorInventory";
import { sha256 } from "../session/sha256";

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

export type StoreInfo = CaptureStoreInfo;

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
  const parts = validStoreInfoParts(value as UsbMap);
  if (!parts) return { ok: false, reason: "The Floor's capture-store state could not be read." };
  const { format, slots, fileMax, putMax, mounted, mountedFlag, free, armedFlag, idle, layout, versionMap, region } =
    parts;
  const blank = mounted === 0 && typeof idle === "number" && (idle & 0xff) === 2;
  return {
    ok: true,
    value: {
      format,
      slots,
      fileMax,
      putMax,
      mounted: mountedFlag,
      blank,
      free,
      armed: armedFlag,
      ...(layout === undefined ? {} : { layout }),
      ...(versionMap === undefined ? {} : { versionMap }),
      ...(region === undefined ? {} : { versionRegion: region }),
    },
  };
}

/** Reads and type-checks the complete INFO words without applying a permissive default. */
function validStoreInfoParts(map: UsbMap): {
  format: number | null;
  slots: number;
  fileMax: number;
  putMax: number;
  mounted: UsbValue | undefined;
  mountedFlag: boolean;
  free: number;
  armedFlag: boolean;
  idle: UsbValue | undefined;
  layout: StoreOpaqueValue | undefined;
  versionMap: StoreOpaqueValue | undefined;
  region: StoreVersionRegionInfo | undefined;
} | null {
  const numbers = storeInfoNumbers(map);
  const flags = storeInfoFlags(map);
  const extras = storeInfoExtras(map);
  if (!numbers || !flags || !extras) return null;
  return { ...numbers, ...flags, ...extras };
}

/** Reads and checks the required numeric INFO words. */
function storeInfoNumbers(
  map: UsbMap,
): { format: number | null; slots: number; fileMax: number; putMax: number; free: number } | null {
  const format = storeField(map, 1, "fmt");
  const slots = storeField(map, 2, "n");
  const fileMax = storeField(map, 3, "file_max");
  const putMax = storeField(map, 4, "put_max");
  const free = storeField(map, 6, "free");
  if ((format !== null && typeof format !== "number") || typeof slots !== "number") return null;
  if (typeof fileMax !== "number" || typeof putMax !== "number" || typeof free !== "number") return null;
  return { format, slots, fileMax, putMax, free };
}

/** Reads the mount/armed flags and idle state, rejecting values outside their valid encodings. */
function storeInfoFlags(map: UsbMap): {
  mounted: UsbValue | undefined;
  mountedFlag: boolean;
  armedFlag: boolean;
  idle: UsbValue | undefined;
} | null {
  const mounted = storeField(map, 5, "mounted");
  const armed = storeField(map, 14, "armed");
  const mountedFlag = boolFlag(mounted);
  const armedFlag = boolFlag(armed);
  if (mountedFlag === null || armedFlag === null) return null;
  return { mounted, mountedFlag, armedFlag, idle: storeField(map, 35, "idle_st") };
}

/** Reads the optional opaque Full-layout values and version-region state. */
function storeInfoExtras(map: UsbMap): {
  layout: StoreOpaqueValue | undefined;
  versionMap: StoreOpaqueValue | undefined;
  region: StoreVersionRegionInfo | undefined;
} | null {
  const layout = opaqueStoreField(map, 10, "layout");
  const versionMap = opaqueStoreField(map, 15, "vmap");
  const region = decodeVersionRegion(map);
  return layout === null || versionMap === null || region === null ? null : { layout, versionMap, region };
}

/** Reads one opaque Full-layout token without inventing a default or retaining arbitrary fields. */
function opaqueStoreField(map: UsbMap, number: number, name: string): StoreOpaqueValue | undefined | null {
  const value = storeField(map, number, name);
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.length > 0) return value;
  if (value instanceof Uint8Array && value.length > 0) return new TextDecoder().decode(value);
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffffff) return value;
  return null;
}

/** Decodes the optional version-region mount and free-capacity facts from INFO. */
function decodeVersionRegion(map: UsbMap): StoreVersionRegionInfo | undefined | null {
  const mounted = storeField(map, 39, "vmounted");
  const free = storeField(map, 40, "vfree");
  if (mounted === undefined) return free === undefined ? undefined : null;
  if (mounted !== 0 && mounted !== 1 && mounted !== 2) return null;
  if (free !== undefined && (typeof free !== "number" || !Number.isInteger(free) || free < 0)) return null;
  return {
    format: 1,
    mounted: mounted === 1 || mounted === 2,
    blank: mounted === 2,
    ...(typeof free === "number" ? { free } : {}),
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

/** Maps one editor capture version to its fixed version-region place. */
export function storePlaceOf(version: CaptureKind): number {
  if (version === "original") return 1;
  if (version === "light16") return 2;
  if (version === "light14") return 3;
  if (version === "pedal") return 4;
  return 5;
}

/** Produces the 16-byte content id the capture store keeps and its 32-hex display identity. */
export function captureStoreIdentity(data: Uint8Array): { identity: string; cid: Uint8Array } {
  let contentId: string;
  try {
    contentId = inspectPayload(data).contentId;
  } catch {
    contentId = sha256(data);
  }
  const identity = contentId.slice(0, 32);
  return { identity, cid: hexBytes(identity) };
}

/** Converts one 32-hex capture identity into the 16 bytes the firmware stores. */
export function hexBytes(hex: string): Uint8Array {
  return Uint8Array.from({ length: Math.floor(hex.length / 2) }, (_, index) =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16),
  );
}

/** Converts a stable textual amplifier id into the firmware's 32-bit key, or null when malformed. */
export function parseStoreAmpId(value: string): number | null {
  if (!/^[0-9a-f]{1,8}$/i.test(value)) return null;
  const parsed = Number.parseInt(value, 16);
  return parsed > 0 && parsed <= 0xffffffff ? parsed >>> 0 : null;
}

/** Decodes one LIST page and returns no partial list on an invalid entry. */
export function decodeStoreList(value: unknown, versionAware = false): StoreDecodeResult<StoreListPage> {
  if (!(value instanceof Map)) return { ok: false, reason: "The Floor's capture list could not be read." };
  const map = value as UsbMap;
  const total = storeField(map, 1, "total");
  const raw = storeField(map, 2, "entries");
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0 || !Array.isArray(raw)) {
    return { ok: false, reason: "The Floor's capture list could not be read." };
  }
  const entries: StoreEntry[] = [];
  if (raw.length > total) return { ok: false, reason: "The Floor's capture list could not be read." };
  for (const item of raw) {
    const entry = decodeStoreEntry(item, versionAware);
    if (!entry) return { ok: false, reason: "The Floor's capture list could not be read." };
    entries.push(entry);
  }
  return { ok: true, value: { total, entries } };
}

/** Decodes a LIST row's kind, layer byte, name and content identity. */
function decodeStoreEntry(value: UsbValue | undefined, versionAware: boolean): StoreEntry | null {
  if (!(value instanceof Map)) return null;
  const map = value as UsbMap;
  const number = storeField(map, 11, "idx");
  const kindWord = storeField(map, 5, "kind");
  const name = storeField(map, 8, "name");
  const identity = storeField(map, 9, "cid");
  const length = storeField(map, 6, "length");
  const crc = storeField(map, 7, "crc");
  const state = storeField(map, 16, "state");
  if (typeof number !== "number" || number < 1 || number > 128) return null;
  if (versionAware) return decodeVersionEntry(map, number, kindWord, state, name, identity, length, crc);
  if (typeof kindWord !== "number") return null;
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

/** Decodes one version-region row while preserving damaged and absent-base entries. */
function decodeVersionEntry(
  map: UsbMap,
  number: number,
  kindWord: UsbValue | undefined,
  state: UsbValue | undefined,
  name: UsbValue | undefined,
  identity: UsbValue | undefined,
  length: UsbValue | undefined,
  crc: UsbValue | undefined,
): StoreVersionEntry | null {
  const place = storeField(map, 42, "place");
  if (typeof place !== "number" || !Number.isInteger(place) || place < 0 || place > 5) return null;
  if (isDamaged(state)) {
    const damagedVersion = versionAtPlace(place);
    return damagedVersion === null ? null : damagedVersionEntry(number, damagedVersion, place);
  }
  if (typeof kindWord !== "number") return null;
  const version = captureKindOf(kindWord & 0xff, (kindWord >> 8) & 0xff);
  if (!version || (place !== 0 && storePlaceOf(version) !== place)) return null;
  if (typeof name !== "string" && !(name instanceof Uint8Array)) return null;
  if (!(identity instanceof Uint8Array) || identity.length === 0) return null;
  const ampId = ampIdText(storeField(map, 43, "amp"));
  if (place > 0 && (ampId === undefined || ampId === null)) return null;
  return {
    number,
    kind: version,
    version,
    name: typeof name === "string" ? name : new TextDecoder().decode(name),
    identity: unsignedHex(identity),
    place,
    ...(ampId === null ? {} : { ampId }),
    ...(typeof length === "number" && length > 0 ? { length } : {}),
    ...(typeof crc === "number" ? { crc: crc >>> 0 } : {}),
  };
}

/** Maps a fixed version-region place back to its version name. */
function versionAtPlace(place: number): CaptureKind | null {
  if (place === 1) return "original";
  if (place === 2) return "light16";
  if (place === 3) return "light14";
  if (place === 4) return "pedal";
  if (place === 5) return "full";
  return null;
}

/** Reports a damaged version by its index/place/state without pretending bytes are readable. */
function damagedVersionEntry(number: number, version: CaptureKind, place: number): StoreVersionEntry {
  return { number, kind: version, version, name: "", identity: "", place, damaged: true };
}

/** Checks the firmware's damaged state flag. */
function isDamaged(state: UsbValue | undefined): boolean {
  return state === 1;
}

/** Converts the firmware's optional numeric amplifier identity into a stable textual token. */
function ampIdText(value: UsbValue | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value.toString(16).padStart(8, "0");
  return value === 0 ? undefined : null;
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
