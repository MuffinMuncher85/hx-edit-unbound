// Entry decoration, payload evidence and slot inventory for the persistent NAM library.

import {
  VERSIONS,
  VERSION_PAYLOAD_PATTERN,
  decorateEntry,
  isPendingSlot,
  isVersionKey,
  validateSlotInventory,
  type CatalogEntry,
  type SlotInventory,
  type VersionKey,
} from "../../domain/backend/library";
import { isRecord, type UnknownRecord } from "../../domain/backend/catalog/catalogRecord";

interface StoredPayload {
  key: VersionKey;
  payload: string;
}

interface LibraryEntryStateOptions {
  readCatalog: () => UnknownRecord;
  originalPath: (identity: string, entry: CatalogEntry) => string | null;
  changed: () => void;
}

/** Implements the `defaultSlotInventory` helper in the library entry state module. */
function defaultSlotInventory(): SlotInventory {
  return { generation: -1, state: "unverified", entries: [], remembered: new Set() };
}

export class LibraryEntryState {
  private slotInventory = defaultSlotInventory();
  private readonly payloadIndex = new Map<string, Set<string>>();
  private readonly pendingSlots = new Map<number, string>();
  private readonly readCatalog: () => UnknownRecord;
  private readonly originalPath: (identity: string, entry: CatalogEntry) => string | null;
  private readonly changed: () => void;

  /** Initializes the LibraryEntryState instance and its dependencies. */
  constructor(options: LibraryEntryStateOptions) {
    this.readCatalog = options.readCatalog;
    this.originalPath = options.originalPath;
    this.changed = options.changed;
  }

  /** Implements the `storedPayload` helper in the library entry state module. */
  private storedPayload(key: string, version: unknown): StoredPayload | null {
    if (!isVersionKey(key) || VERSIONS[key].extension !== ".nam" || !isRecord(version)) return null;
    const payload = version["payload"];
    return typeof payload === "string" && VERSION_PAYLOAD_PATTERN.test(payload) ? { key, payload } : null;
  }

  /** Collects the version payloads. */
  private collectVersionPayloads(
    identity: string,
    versions: UnknownRecord,
    found: Map<string, { identity: string; key: VersionKey }>,
  ): void {
    for (const [key, version] of Object.entries(versions)) {
      const stored = this.storedPayload(key, version);
      if (stored) found.set(stored.payload, { identity, key: stored.key });
    }
  }

  /** Implements the `versionPayloads` helper in the library entry state module. */
  private versionPayloads(catalog: UnknownRecord): Map<string, { identity: string; key: VersionKey }> {
    const found = new Map<string, { identity: string; key: VersionKey }>();
    for (const [identity, value] of Object.entries(catalog)) {
      if (!isRecord(value)) continue;
      const versions = isRecord(value["versions"]) ? value["versions"] : {};
      this.collectVersionPayloads(identity, versions, found);
    }
    return found;
  }

  /** Implements the `decorationFor` helper in the library entry state module. */
  private decorationFor(
    identity: string,
    entry: CatalogEntry,
    versionPayloads: ReadonlyMap<string, { identity: string; key: VersionKey }>,
  ): Parameters<typeof decorateEntry>[2] {
    return {
      originalAvailable: (entry.format ?? ".nam") === ".nam" || this.originalPath(identity, entry) !== null,
      payloads: this.payloadIndex.get(identity),
      versionPayloads,
      slotInventory: this.slotInventory,
      pendingSlots: this.pendingSlots,
    };
  }

  /** nam_library.entries: catalog entries decorated with versions, quality and slot evidence. */
  entries(): Record<string, CatalogEntry> {
    const catalog = this.readCatalog();
    const versionPayloads = this.versionPayloads(catalog);
    const result: Record<string, CatalogEntry> = {};
    for (const [identity, value] of Object.entries(catalog)) {
      if (!isRecord(value)) continue;
      const entry = value as CatalogEntry;
      result[identity] = decorateEntry(identity, entry, this.decorationFor(identity, entry, versionPayloads));
    }
    return result;
  }

  /** nam_library.set_slot_inventory: consume the observer's accepted, atomic view. */
  setSlotInventory(value: unknown): boolean {
    const inventory = validateSlotInventory(value);
    if (!inventory || inventory.generation < this.slotInventory.generation) return false;
    this.slotInventory = inventory;
    if (inventory.state !== "refreshing") this.pendingSlots.clear();
    this.changed();
    return true;
  }

  /** nam_library.mark_pending: acknowledge a permanent import (amber is not readback proof). */
  markPending(identity: string, slot: unknown): boolean {
    if (!isPendingSlot(slot)) return false;
    if (!Object.prototype.hasOwnProperty.call(this.readCatalog(), identity)) return false;
    this.pendingSlots.set(slot, identity);
    this.changed();
    return true;
  }

  /** In-memory payload evidence; inspecting the converted WAV is left to the caller. */
  registerPayloadId(identity: string, payload: string): void {
    if (!Object.prototype.hasOwnProperty.call(this.readCatalog(), identity)) {
      throw new Error("Library capture identity changed");
    }
    const payloads = this.payloadIndex.get(identity) ?? new Set<string>();
    payloads.add(payload);
    this.payloadIndex.set(identity, payloads);
    this.changed();
  }
}
