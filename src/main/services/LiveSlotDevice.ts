// The unit's User IR slot memory: list/read it, write a slot and prove the read-back, or put the previous
// slot back when the write or the following block edit fails.

import type { LiveEditor } from "../../domain/backend/live/liveTypes";
import { SlotError, contentIdOfSamples } from "../../domain/backend/live/liveSlots";
import type { LibraryRepository } from "./LibraryRepository";

export interface SlotPayload {
  name: string;
  samples: number[];
  contentId: string;
}

export interface SlotSnapshot extends SlotPayload {}

export interface LiveSlotDeviceOptions {
  editor: LiveEditor;
  repository: LibraryRepository;
  trace?: (message: string) => void;
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class LiveSlotDevice {
  private namesMap = new Map<number, string>();
  private contentMap = new Map<number, string>();
  private epoch = 0;
  synced = false;
  error = "";

  /** Initializes the LiveSlotDevice instance and its dependencies. */
  constructor(private readonly options: LiveSlotDeviceOptions) {}

  /** Returns the names value. */
  get names(): ReadonlyMap<number, string> {
    return this.namesMap;
  }
  /** Returns the content value. */
  get content(): ReadonlyMap<number, string> {
    return this.contentMap;
  }

  /** Implements the `slots` helper in the live slot device module. */
  slots(): [number, string][] {
    return [...this.namesMap.entries()].sort(([left], [right]) => left - right);
  }

  /** Implements the `occupied` helper in the live slot device module. */
  occupied(slot: number): boolean {
    return this.namesMap.has(slot);
  }
  /** Implements the `nameOf` helper in the live slot device module. */
  nameOf(slot: number): string | undefined {
    return this.namesMap.get(slot);
  }
  /** Implements the `contentOf` helper in the live slot device module. */
  contentOf(slot: number): string | undefined {
    return this.contentMap.get(slot);
  }

  /** Reads the slot. */
  readSlot(slot: number): SlotSnapshot | null {
    const found = this.options.editor.readIr(slot - 1);
    if (!found) return null;
    const [name, samples] = found;
    return { name: String(name), samples: [...samples], contentId: contentIdOfSamples(samples) };
  }

  /** Implements the `slotSnapshot` helper in the live slot device module. */
  slotSnapshot(slot: number): SlotSnapshot | null {
    if (!this.occupied(slot)) return null;
    const read = this.readSlot(slot);
    if (!read) throw new SlotError(`Could not read User IR slot ${slot} before replacing it.`);
    return read;
  }

  /** Writes the slot. */
  writeSlot(slot: number, payload: SlotPayload): void {
    this.options.editor.uploadIr(slot - 1, payload.name, payload.samples);
    const read = this.readSlot(slot);
    if (!read || read.contentId !== payload.contentId) {
      throw new SlotError(`The unit did not keep ${payload.name} in User IR slot ${slot}.`);
    }
    this.namesMap.set(slot, read.name);
    this.contentMap.set(slot, read.contentId);
  }

  /** Clears the slot. */
  clearSlot(slot: number): void {
    this.options.editor.clearIr(slot - 1);
    this.namesMap.delete(slot);
    this.contentMap.delete(slot);
  }

  /** Restores the slot. */
  restoreSlot(slot: number, previous: SlotSnapshot | null): void {
    if (previous === null) {
      this.restoreEmpty(slot);
      return;
    }
    try {
      this.options.editor.uploadIr(slot - 1, previous.name, previous.samples);
      const read = this.readSlot(slot);
      if (read && read.contentId === previous.contentId) {
        this.namesMap.set(slot, read.name);
        this.contentMap.set(slot, read.contentId);
        return;
      }
    } catch (error) {
      this.options.trace?.(`floor live: could not restore User IR slot ${slot} (${errorText(error)})`);
    }
    this.namesMap.delete(slot);
    this.contentMap.delete(slot);
  }

  /** Restores the empty. */
  private restoreEmpty(slot: number): void {
    try {
      this.options.editor.clearIr(slot - 1);
    } catch (error) {
      this.options.trace?.(`floor live: could not clear User IR slot ${slot} (${errorText(error)})`);
    }
    this.namesMap.delete(slot);
    this.contentMap.delete(slot);
  }

  /** Implements the `sync` operation. */
  sync(): boolean {
    try {
      const listed = this.options.editor.irSlots();
      const names = new Map<number, string>();
      for (const [zero, name] of listed) names.set(zero + 1, String(name));
      const content = new Map<number, string>();
      const failure = this.readListed(names, content);
      this.namesMap = names;
      this.contentMap = content;
      this.epoch += 1;
      this.storeInventory(content);
      this.synced = true;
      this.error = failure;
      return true;
    } catch (error) {
      this.error = errorText(error);
      return false;
    }
  }

  /** Reads the listed. */
  private readListed(names: Map<number, string>, content: Map<number, string>): string {
    let failure = "";
    for (const slot of [...names.keys()].sort((left, right) => left - right)) {
      if (slot === 128) continue;
      const problem = this.readIntoInventory(slot, names, content);
      if (!failure) failure = problem;
    }
    return failure;
  }

  /** Reads the into inventory. */
  private readIntoInventory(slot: number, names: Map<number, string>, content: Map<number, string>): string {
    try {
      const found = this.options.editor.readIr(slot - 1);
      if (!found) return "";
      names.set(slot, String(found[0]));
      content.set(slot, contentIdOfSamples(found[1]));
      return "";
    } catch (error) {
      return errorText(error);
    }
  }

  /** Implements the `storeInventory` helper in the live slot device module. */
  private storeInventory(content: ReadonlyMap<number, string>): void {
    const entries = [...content.entries()].filter(([slot]) => slot < 128).sort(([left], [right]) => left - right);
    try {
      this.options.repository.setSlotInventory({
        epoch: this.epoch,
        state: "verified",
        entries,
        remembered: [],
      });
    } catch (error) {
      this.options.trace?.(`floor live: could not keep the User IR slot inventory (${errorText(error)})`);
    }
  }

  /** Synchronizes the quietly. */
  syncQuietly(): void {
    try {
      this.sync();
    } catch (error) {
      this.error = errorText(error);
    }
  }
}
