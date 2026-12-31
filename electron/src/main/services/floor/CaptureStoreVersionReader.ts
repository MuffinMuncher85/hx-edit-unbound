// Complete version-aware store reads used by the version adapter and by ordinary lists on region-capable firmware.

import {
  STORE_COMMAND,
  STORE_PAGE,
  decodeStoreInfo,
  decodeStoreList,
  encodeStoreRequest,
  type StoreDecodeResult,
  type StoreInfo,
} from "../../../domain/backend/firmware/captureStoreProtocol";
import type { StoreEntry, StoreList } from "../../../shared/types/floorCapture";
import type { LiveEditorChannel } from "../../../domain/backend/live/liveTypes";
import type { CaptureStoreWriteResult } from "./CaptureStoreWorkerAdapter";
import type { VersionCaptureWriteParams } from "./CaptureStoreVersionAdapter";
import { crc32 } from "../../../domain/backend/firmware/crc32";
import type { UsbValue } from "../../../domain/backend/usb/types";

/** Reads only complete store information and version-aware inventories. */
export class CaptureStoreVersionReader {
  constructor(private readonly channel: LiveEditorChannel) {}

  /** Reads the current store information, including Full layout and version-region state. */
  info(): StoreDecodeResult<StoreInfo> {
    return decodeStoreInfo(this.channel.request(STORE_COMMAND, encodeStoreRequest("INFO")));
  }

  /** Reads every page of the version-aware list and rejects a short or inconsistent inventory. */
  list(connectionId: string): StoreDecodeResult<StoreList> {
    const entries: StoreEntry[] = [];
    let total: number | null = null;
    for (let start = 0; ; start += STORE_PAGE) {
      const reply = this.channel.request(STORE_COMMAND, encodeStoreRequest("LIST", { 2: start, 3: STORE_PAGE, 16: 1 }));
      const page = decodeStoreList(reply, true);
      if (!page.ok || (total !== null && page.value.total !== total)) return invalidList();
      total = page.value.total;
      entries.push(...page.value.entries);
      if (entries.length >= total) break;
      if (!page.value.entries.length) return invalidList();
    }
    if (total === null || entries.length !== total) return invalidList();
    return { ok: true, value: { connectionId, entries, versionRegion: true, complete: true } };
  }
}

/** Sends a version BEGIN with its bounded key set and the current Full layout values. */
export function beginVersionRequest(
  channel: LiveEditorChannel,
  params: VersionCaptureWriteParams,
  info: StoreInfo,
  prepared: { number: number; token: number },
  ampId: number,
  kind: { kind: number; layers: number },
  content: { name: string; cid: Uint8Array; length: number },
): void {
  const fields: Record<number, UsbValue> = {
    2: prepared.token,
    5: kind.kind | (kind.layers << 8),
    6: content.length,
    7: crc32(params.data ?? new Uint8Array()),
    8: content.name,
    9: content.cid,
    11: prepared.number,
    13: params.mode === "replace" ? 1 : 0,
    15: ampId,
  };
  if (params.kind === "full") {
    fields[10] = info.layout ?? "";
    fields[14] = info.versionMap ?? "";
  }
  channel.request(STORE_COMMAND, encodeStoreRequest("BEGIN", fields));
}

/** Sends the version COMMIT for the staged token and whether this operation replaces an occupant. */
export function commitVersionRequest(channel: LiveEditorChannel, token: number, replace: boolean): void {
  channel.request(STORE_COMMAND, encodeStoreRequest("COMMIT", { 2: token, 13: replace ? 1 : 0 }));
}

/** Gives a stable refusal for a short or internally inconsistent list. */
function invalidList(): StoreDecodeResult<StoreList> {
  return { ok: false, reason: "The Floor's version list could not be read." };
}

/** Checks that every sibling entry other than the replaced/deleted one still exists with the same bytes. */
export function siblingsPreserved(
  before: readonly StoreEntry[],
  after: readonly StoreEntry[],
  target?: StoreEntry,
): boolean {
  return before
    .filter((entry) => entry !== target && !(target !== undefined && entry.number !== target.number))
    .every((entry) =>
      after.some(
        (candidate) =>
          candidate.number === entry.number &&
          candidate.version === entry.version &&
          candidate.place === entry.place &&
          candidate.ampId === entry.ampId &&
          candidate.identity === entry.identity,
      ),
    );
}

/** A refused version write with a player-facing reason. */
export function refusedVersionWrite(reason: string): CaptureStoreWriteResult {
  return { ok: false, outcome: "refused", reason };
}

/** Converts an unknown thrown value into a short reason. */
export function versionErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
