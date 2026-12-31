// Version-region and Full capture-store transactions. Every write is bound to one number, kind and amplifier,
// is rechecked against the current inventory, and is confirmed only by a fresh version-aware list.

import { randomBytes } from "node:crypto";

import {
  STORE_ARM_MAGIC,
  STORE_COMMAND,
  captureStoreIdentity,
  encodeStoreRequest,
  hexBytes,
  parseStoreAmpId,
  storeField,
  storeKindOf,
  type StoreDecodeResult,
  type StoreInfo,
} from "../../../domain/backend/firmware/captureStoreProtocol";
import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type { StoreEntry, StoreList, StoreOpaqueValue } from "../../../shared/types/floorCapture";
import { captureStorePayload } from "../../../domain/backend/ir";
import type { UsbMap } from "../../../domain/backend/usb/types";
import type { LiveEditorChannel } from "../../../domain/backend/live/liveTypes";
import type { CaptureStoreWriteResult } from "./CaptureStoreWorkerAdapter";
import {
  CaptureStoreVersionReader,
  beginVersionRequest,
  commitVersionRequest,
  refusedVersionWrite as refused,
  siblingsPreserved,
  versionErrorText as errorText,
} from "./CaptureStoreVersionReader";

/** One explicit version-region upload, replacement or deletion. */
export interface VersionCaptureWriteParams {
  mode: "upload" | "replace" | "delete";
  kind: CaptureKind;
  number: number;
  ampId: string;
  name?: string;
  data?: Uint8Array;
  expectedIdentity?: string;
  layout?: StoreOpaqueValue;
  versionMap?: StoreOpaqueValue;
}

/** Transactional access to the version region and its Full place. */
export class CaptureStoreVersionAdapter {
  private putMax = 960;
  private readonly reader: CaptureStoreVersionReader;

  /** Creates the adapter over the one exclusive librarian channel. */
  constructor(private readonly channel: LiveEditorChannel) {
    this.reader = new CaptureStoreVersionReader(channel);
  }

  /** Reads the current store information, including layout and the version region. */
  info(): StoreDecodeResult<StoreInfo> {
    return this.reader.info();
  }

  /** Reads every page of the firmware's version-aware inventory. */
  list(connectionId: string): StoreDecodeResult<StoreList> {
    return this.reader.list(connectionId);
  }

  /** Uploads or replaces one version after checking the current number and amplifier facts. */
  upload(params: VersionCaptureWriteParams): CaptureStoreWriteResult {
    if (!params.data || !params.name) return refused("The version's data or name is missing.");
    const info = this.info();
    if (
      !info.ok ||
      !info.value.mounted ||
      !info.value.versionRegion?.mounted ||
      (params.kind === "full" && (!info.value.layout || !info.value.versionMap))
    )
      return refused("The Floor's current version-region or Full layout information is unavailable.");
    if (params.kind === "full" && (params.layout !== info.value.layout || params.versionMap !== info.value.versionMap))
      return refused("The Floor's Full-capture layout changed; identify it again.");
    const before = this.list("preflight");
    if (!before.ok) return refused(before.reason);
    const prepared = this.prepare(params, before.value.entries);
    if ("ok" in prepared) return prepared;
    return this.commit(params, info.value, prepared);
  }

  /** Deletes one version after proving its observed identity and preserving every sibling. */
  delete(params: VersionCaptureWriteParams): CaptureStoreWriteResult {
    const before = this.list("delete-check");
    if (!before.ok) return refused(before.reason);
    const target = this.findTarget(params, before.value.entries);
    if (!target.ok) return target;
    if (!this.arm(true)) return refused("The Floor's capture-store write gate did not open.");
    let sent = false;
    try {
      this.channel.request(
        STORE_COMMAND,
        encodeStoreRequest("DELETE", {
          11: params.number,
          9: hexBytes(target.entry.identity),
          17: target.entry.place ?? 0,
        }),
      );
      sent = true;
      return this.confirmDelete(params, target.entry, before.value.entries);
    } catch (error) {
      return { ok: false, outcome: sent ? "unknown" : "refused", reason: errorText(error) };
    } finally {
      this.arm(false);
    }
  }

  /** Validates one upload/replace decision against the fresh version inventory. */
  private prepare(
    params: VersionCaptureWriteParams,
    entries: readonly StoreEntry[],
  ): { target?: StoreEntry; number: number; token: number; before: readonly StoreEntry[] } | CaptureStoreWriteResult {
    if (!Number.isInteger(params.number) || params.number < 1 || params.number > 128)
      return refused("A version write needs a valid number.");
    const ampId = parseStoreAmpId(params.ampId);
    if (ampId === null) return refused("The version write needs a valid amplifier identity.");
    const atNumber = entries.filter((entry) => entry.number === params.number);
    if (atNumber.some((entry) => entry.ampId !== undefined && entry.ampId !== params.ampId))
      return refused("Another amplifier owns that capture number.");
    if (params.mode === "replace") {
      const target = this.findTarget(params, entries);
      if (!target.ok) return target;
      if (target.entry.place === 0) return refused("A version operation cannot replace the base capture.");
      if (params.kind === "full" && atNumber.some((entry) => entry !== target.entry))
        return refused("A Full capture must keep its own number.");
      if (atNumber.some((entry) => entry.version === params.kind && entry !== target.entry))
        return refused("That version already exists under this amplifier.");
      return { target: target.entry, number: params.number, token: this.token(), before: entries };
    }
    if (atNumber.some((entry) => entry.version === params.kind))
      return refused("That version already exists; choose Replace explicitly.");
    if (params.kind === "full" && atNumber.length) return refused("A Full capture must keep its own number.");
    return { number: params.number, token: this.token(), before: entries };
  }

  /** Starts, fills and commits one version transaction, then verifies the fresh inventory. */
  private commit(
    params: VersionCaptureWriteParams,
    info: StoreInfo,
    prepared: { target?: StoreEntry; number: number; token: number; before: readonly StoreEntry[] },
  ): CaptureStoreWriteResult {
    const data = params.data ? captureStorePayload(params.data) : undefined;
    const name = params.name;
    const ampId = parseStoreAmpId(params.ampId);
    const kind = storeKindOf(params.kind);
    if (!data || !name || ampId === null || !kind) return refused("The capture data is incomplete.");
    if (!this.arm(true)) return refused("The Floor's capture-store write gate did not open.");
    let begun = false;
    let committed = false;
    try {
      const identity = captureStoreIdentity(params.data!);
      beginVersionRequest(this.channel, { ...params, data }, info, prepared, ampId, kind, {
        name,
        cid: identity.cid,
        length: data.length,
      });
      begun = true;
      this.puts(prepared.token, data);
      commitVersionRequest(this.channel, prepared.token, params.mode === "replace");
      committed = true;
      return this.confirmWrite(params, identity.identity, prepared.target, prepared.before);
    } catch (error) {
      if (begun && !committed) this.abort(prepared.token, prepared.number);
      return { ok: false, outcome: begun ? "unknown" : "refused", reason: errorText(error) };
    } finally {
      this.arm(false);
    }
  }

  /** Sends the payload in the bounded chunks the Floor's BEGIN reply permits. */
  private puts(token: number, data: Uint8Array): void {
    for (let offset = 0; offset < data.length; offset += this.putMax)
      this.channel.request(
        STORE_COMMAND,
        encodeStoreRequest("PUT", { 2: token, 3: offset, 4: data.subarray(offset, offset + this.putMax) }),
      );
  }

  /** Proves the requested version and every existing sibling after a write. */
  private confirmWrite(
    params: VersionCaptureWriteParams,
    identity: string,
    replaced: StoreEntry | undefined,
    before: readonly StoreEntry[],
  ): CaptureStoreWriteResult {
    const after = this.list("write-check");
    if (!after.ok) return { ok: false, outcome: "unknown", reason: after.reason };
    const found = after.value.entries.find(
      (entry) =>
        entry.number === params.number &&
        entry.version === params.kind &&
        entry.ampId === params.ampId &&
        entry.identity === identity,
    );
    if (!found) return { ok: false, outcome: "unknown", reason: "The version list does not confirm that write." };
    if (!siblingsPreserved(before, after.value.entries, replaced))
      return { ok: false, outcome: "unknown", reason: "The version list no longer shows every sibling." };
    if (replaced && replaced.identity === identity) return { ok: true, number: params.number, unchanged: true };
    return { ok: true, number: params.number };
  }

  /** Reads the current target and checks the identity the player chose. */
  private findTarget(
    params: VersionCaptureWriteParams,
    entries: readonly StoreEntry[],
  ): { ok: true; entry: StoreEntry } | { ok: false; outcome: "refused" | "unknown"; reason: string } {
    const target = entries.find(
      (entry) => entry.number === params.number && entry.version === params.kind && entry.ampId === params.ampId,
    );
    if (!target)
      return { ok: false, outcome: "refused", reason: "That version is no longer on the Floor at the chosen number." };
    if (target.place === 0)
      return { ok: false, outcome: "refused", reason: "A version operation cannot target the base capture." };
    if (!params.expectedIdentity || target.identity !== params.expectedIdentity)
      return { ok: false, outcome: "refused", reason: "That version is no longer the occupant you saw." };
    return { ok: true, entry: target };
  }

  /** Confirms that the deleted version is gone and every other entry at the number survived. */
  private confirmDelete(
    params: VersionCaptureWriteParams,
    target: StoreEntry,
    before: readonly StoreEntry[],
  ): CaptureStoreWriteResult {
    const after = this.list("delete-check");
    if (!after.ok) return { ok: false, outcome: "unknown", reason: after.reason };
    const same = after.value.entries.find(
      (entry) => entry.number === target.number && entry.version === target.version && entry.ampId === target.ampId,
    );
    if (same) return { ok: false, outcome: "unknown", reason: "The version is still listed after deletion." };
    if (!siblingsPreserved(before, after.value.entries, target))
      return { ok: false, outcome: "unknown", reason: "A sibling version is missing after deletion." };
    return { ok: true, number: params.number };
  }

  /** Opens or closes the firmware's capture-store write gate. */
  private arm(open: boolean): boolean {
    try {
      const reply = this.channel.request(
        STORE_COMMAND,
        encodeStoreRequest("ARM", { 12: STORE_ARM_MAGIC, 13: open ? 1 : 0 }),
      );
      const map = reply instanceof Map ? (reply as UsbMap) : null;
      return !open || (map !== null && storeField(map, 14, "armed") === 1);
    } catch {
      return false;
    }
  }

  /** Makes one unpredictable transaction token. */
  private token(): number {
    return randomBytes(4).readUInt32LE(0);
  }

  /** Best-effort abort after a started transaction. */
  private abort(token: number, number: number): void {
    try {
      this.channel.request(STORE_COMMAND, encodeStoreRequest("ABORT", { 2: token, 11: number }));
    } catch {
      // The write gate closes below; the next read reports what actually remains.
    }
  }
}
