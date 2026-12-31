// The capture-store transport over the Floor's librarian channel. Reads are paged and validated; mutations
// use the firmware write gate, upload transaction and a fresh LIST read-back before they may report success.

import { randomBytes } from "node:crypto";

import {
  STORE_ARM_MAGIC,
  STORE_COMMAND,
  STORE_PAGE,
  captureStoreIdentity,
  decodeStoreInfo,
  decodeStoreList,
  encodeStoreRequest,
  storeKindOf,
  storeField,
  type StoreDecodeResult,
  type StoreInfo,
  type StoreListPage,
} from "../../../domain/backend/firmware/captureStoreProtocol";
import { crc32 } from "../../../domain/backend/firmware/crc32";
import { captureStorePayload } from "../../../domain/backend/ir";
import type { FirmwareWorkerRequest } from "../../../domain/backend/firmware/workerProtocol";
import type { LiveEditorChannel } from "../../../domain/backend/live/liveTypes";
import type { StoreList } from "../../../shared/types/floorCapture";
import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type { UsbMap, UsbValue } from "../../../domain/backend/usb/types";
import { CaptureStoreVersionAdapter } from "./CaptureStoreVersionAdapter";

export type CaptureStoreWriteResult =
  { ok: true; number: number; unchanged?: boolean } | { ok: false; outcome: "refused" | "unknown"; reason: string };
export type CaptureStoreReadResult = { ok: true; data: Uint8Array } | { ok: false; reason: string };

/** Reads and mutates the capture store through one raw Floor channel. */
export class CaptureStoreWorkerAdapter {
  readonly versions: CaptureStoreVersionAdapter;

  constructor(private readonly channel: LiveEditorChannel) {
    this.versions = new CaptureStoreVersionAdapter(channel);
  }

  /** Reads INFO words; an unavailable channel or malformed answer never becomes a usable store. */
  info(): StoreDecodeResult<StoreInfo> {
    return decodeStoreInfo(this.channel.request(STORE_COMMAND, encodeStoreRequest("INFO")));
  }

  /** Reads every LIST page and rejects an incomplete list instead of presenting a partial inventory. */
  list(connectionId: string, versionAware = false): StoreDecodeResult<StoreList> {
    if (versionAware) return this.versions.list(connectionId);
    let expected: number | null = null;
    const entries: StoreListPage["entries"][number][] = [];
    for (let start = 0; ; start += STORE_PAGE) {
      const reply = this.channel.request(STORE_COMMAND, encodeStoreRequest("LIST", { 2: start, 3: STORE_PAGE }));
      const page = decodeStoreList(reply);
      if (!page.ok) return page;
      if (expected !== null && page.value.total !== expected) return invalidList();
      expected = page.value.total;
      entries.push(...page.value.entries);
      if (entries.length >= expected) break;
      if (page.value.entries.length === 0) return invalidList();
    }
    if (expected === null || entries.length !== expected) return invalidList();
    return { ok: true, value: { connectionId, entries, complete: true } };
  }

  /** Reads a stored capture's bytes and verifies the length/CRC from its LIST entry. */
  read(number: number): CaptureStoreReadResult {
    const listing = this.list("read-check");
    if (!listing.ok) return { ok: false, reason: listing.reason };
    const entry = listing.value.entries.find((item) => item.number === number);
    if (!entry?.length) return { ok: false, reason: "The Floor has no readable length for that capture." };
    const out = new Uint8Array(entry.length);
    let offset = 0;
    while (offset < entry.length) {
      const want = Math.min(this.putMax, entry.length - offset);
      const piece = replyBytes(
        this.channel.request(STORE_COMMAND, encodeStoreRequest("READ", { 11: number, 3: offset, 12: want })),
      );
      if (!piece || piece.length === 0 || piece.length > want) {
        return { ok: false, reason: "The Floor returned the wrong amount of capture data." };
      }
      out.set(piece, offset);
      offset += piece.length;
    }
    if (entry.crc !== undefined && crc32(out) !== entry.crc) {
      return { ok: false, reason: "The stored capture does not match its checksum." };
    }
    return { ok: true, data: out };
  }

  /** Uploads one capture to a new/replacement number and verifies the resulting LIST entry. */
  upload(params: Extract<FirmwareWorkerRequest, { method: "capture-store" }>["params"]): CaptureStoreWriteResult {
    if (!params.data || !params.name || !params.kind) return refused("The capture data is incomplete.");
    const kind = storeKindOf(params.kind);
    if (!kind) return refused("That capture version is not a store kind.");
    const preflight = this.uploadPreflight(params);
    if (preflight) return preflight;
    const replacing = params.action === "replace";
    const data = captureStorePayload(params.data);
    const crc = crc32(data);
    const identity = captureStoreIdentity(params.data);
    if (!this.arm(true)) return refused("The Floor's capture-store write gate did not open.");
    let begun = false;
    let committed = false;
    let token: number | undefined;
    let number: number | undefined;
    try {
      const begin = this.begin({ ...params, data }, kind, crc, identity.cid, replacing);
      if (!begin.ok) return begin;
      begun = true;
      token = begin.token;
      number = begin.number;
      this.puts(begin.token, data);
      this.channel.request(
        STORE_COMMAND,
        encodeStoreRequest("COMMIT", { 2: begin.token, 11: begin.number, 7: crc, 13: replacing ? 1 : 0 }),
      );
      committed = true;
      return this.verifyUpload(begin.number, params.kind, identity.identity);
    } catch (error) {
      if (begun && !committed && token !== undefined && number !== undefined) this.abort(token, number);
      return { ok: false, outcome: committed || begun ? "unknown" : "refused", reason: errorText(error) };
    } finally {
      this.arm(false);
    }
  }

  /** Checks Full layout authority and an explicit replacement's observed occupant before arming writes. */
  private uploadPreflight(
    params: Extract<FirmwareWorkerRequest, { method: "capture-store" }>["params"],
  ): CaptureStoreWriteResult | null {
    if (params.kind === "full" && (!params.layout || !params.versionMap))
      return refused("Full capture layout metadata is required before a store upload is safe.");
    if (params.kind === "full") {
      const info = this.info();
      if (
        !info.ok ||
        !info.value.mounted ||
        params.layout !== info.value.layout ||
        params.versionMap !== info.value.versionMap
      )
        return refused("The Floor's current Full-capture layout could not be confirmed.");
    }
    const replacing = params.action === "replace";
    if (replacing && params.number === undefined) return refused("A replacement needs a number.");
    if (replacing && params.expectedIdentity !== undefined) {
      const before = this.list("write-check");
      const occupied = before.ok ? before.value.entries.find((entry) => entry.number === params.number) : undefined;
      if (!occupied || occupied.identity !== params.expectedIdentity)
        return refused("The capture at that number is no longer the occupant you saw.");
    }
    return null;
  }

  /** Deletes a store number after checking its current identity, then verifies it is gone. */
  delete(number: number, expectedIdentity?: string): CaptureStoreWriteResult {
    const before = this.list("delete-check");
    if (!before.ok) return { ok: false, outcome: "refused", reason: before.reason };
    const found = before.value.entries.find((entry) => entry.number === number);
    if (!found) return { ok: false, outcome: "refused", reason: "That capture is no longer on the Floor." };
    if (expectedIdentity && found.identity !== expectedIdentity)
      return refused("Another capture now occupies that number.");
    if (!this.arm(true)) return refused("The Floor's capture-store write gate did not open.");
    let sent = false;
    try {
      const target: Record<number, UsbValue> = found.damaged
        ? { 11: number, 13: 1 }
        : { 11: number, 9: Buffer.from(found.identity, "hex") };
      this.channel.request(STORE_COMMAND, encodeStoreRequest("DELETE", target));
      sent = true;
      const after = this.list("delete-check");
      if (!after.ok) return { ok: false, outcome: "unknown", reason: after.reason };
      return after.value.entries.some((entry) => entry.number === number)
        ? { ok: false, outcome: "unknown", reason: "The capture is still listed after deletion." }
        : { ok: true, number };
    } catch (error) {
      return { ok: false, outcome: sent ? "unknown" : "refused", reason: errorText(error) };
    } finally {
      this.arm(false);
    }
  }

  /** Starts an upload and checks that the Floor chose the requested number and a sane chunk size. */
  private begin(
    params: Extract<FirmwareWorkerRequest, { method: "capture-store" }>["params"],
    kind: { kind: number; layers: number },
    crc: number,
    identity: Uint8Array,
    replacing: boolean,
  ): { ok: true; token: number; number: number } | { ok: false; outcome: "refused"; reason: string } {
    const token = randomBytes(4).readUInt32LE(0);
    const fields: Record<number, UsbValue> = {
      2: token,
      5: kind.kind | (kind.layers << 8),
      6: params.data?.length ?? 0,
      7: crc,
      8: params.name ?? "",
      9: identity,
      11: replacing ? (params.number ?? -1) : (params.number ?? -1),
      13: replacing ? 1 : 0,
    };
    if (params.kind === "full") {
      fields[10] = params.layout ?? "";
      fields[14] = params.versionMap ?? "";
    }
    const map = storeReplyMap(this.channel.request(STORE_COMMAND, encodeStoreRequest("BEGIN", fields)));
    const number = map ? storeField(map, 11, "idx") : undefined;
    const putMax = map ? storeField(map, 4, "put_max") : undefined;
    if (typeof number !== "number" || !Number.isInteger(number) || number < 1 || number > 128)
      return { ok: false, outcome: "refused", reason: "BEGIN returned no usable number." };
    if (params.number !== undefined && number !== params.number)
      return { ok: false, outcome: "refused", reason: "The Floor chose a different number." };
    if (typeof putMax === "number" && putMax > 0) this.putMax = Math.min(putMax, 960);
    return { ok: true, token, number };
  }

  /** Sends the capture payload in bounded PUT chunks. */
  private puts(token: number, data: Uint8Array): void {
    for (let offset = 0; offset < data.length; offset += this.putMax) {
      this.channel.request(
        STORE_COMMAND,
        encodeStoreRequest("PUT", { 2: token, 3: offset, 4: data.subarray(offset, offset + this.putMax) }),
      );
    }
  }

  /** Confirms that the intended number holds the intended kind and content identity. */
  private verifyUpload(number: number, kind: CaptureKind, identity: string): CaptureStoreWriteResult {
    const listing = this.list("write-check");
    if (!listing.ok) return { ok: false, outcome: "unknown", reason: listing.reason };
    const found = listing.value.entries.find((entry) => entry.number === number);
    return found?.kind === kind && found.identity === identity
      ? { ok: true, number }
      : { ok: false, outcome: "unknown", reason: "The Floor's list does not confirm the capture at that number." };
  }

  /** Opens or closes the firmware write gate. */
  private arm(open: boolean): boolean {
    try {
      const reply = this.channel.request(
        STORE_COMMAND,
        encodeStoreRequest("ARM", { 12: STORE_ARM_MAGIC, 13: open ? 1 : 0 }),
      );
      const map = storeReplyMap(reply);
      if (!open) return true;
      return map !== null && storeField(map, 14, "armed") === 1;
    } catch {
      return false;
    }
  }

  /** Best-effort abort for a started transaction. */
  private abort(token: number, number: number): void {
    try {
      this.channel.request(STORE_COMMAND, encodeStoreRequest("ABORT", { 2: token, 11: number }));
    } catch {
      // The write gate is locked below; the next read reports whether any staging remains.
    }
  }

  private putMax = 960;
}

/** Gives a stable reason for a short or inconsistent multi-page list. */
function invalidList(): StoreDecodeResult<StoreList> {
  return { ok: false, reason: "The Floor's capture list could not be read." };
}

/** A refused write result with a player-facing reason. */
function refused(reason: string): CaptureStoreWriteResult {
  return { ok: false, outcome: "refused", reason };
}

/** Converts an unknown thrown value into a short reason. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Reads bytes from a READ reply without turning a malformed value into data. */
function replyBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (typeof value !== "string") return null;
  return Uint8Array.from(value, (char) => char.charCodeAt(0) & 0xff);
}

/** Rejects replies that are not MessagePort maps. */
function storeReplyMap(value: unknown): UsbMap | null {
  return value instanceof Map ? (value as UsbMap) : null;
}
