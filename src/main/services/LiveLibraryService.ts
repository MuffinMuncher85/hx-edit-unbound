// The live session's persistent NAM library port: the Workbench library view, catalogue edits and file
// imports over LibraryRepository. The repository owns the files; this class only shapes messages.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import { samplesFromWav } from "../../domain/backend/ir";
import { inspectPayload } from "../../domain/backend/live/floorInventory";
import type { LiveLibraryAction, LiveLibraryPort, LiveSlotsPort } from "../../domain/backend/live/liveTypes";
import { checkNam, pickIcon, type IconRules } from "../../domain/backend/library";
import { base64Decode } from "../../domain/backend/session/bytes";
import { buildLibraryView } from "../../domain/backend/session/libraryView";
import { libraryMessage, notice } from "../../domain/backend/session/messages";
import { checkedLibrary } from "../../domain/backend/session/settings";
import type { DemoLibraryView, NamConverterPort } from "../../domain/backend/session/types";
import type { ServerMessage } from "../../shared/protocol/messages";
import { LibraryRepository } from "./LibraryRepository";
import { dataFolder } from "./paths";

export interface LiveLibraryOptions {
  folder: string;
  iconRules?: IconRules;
  pickerGroups?: { label: string; ids: string[] }[];
  knownIcons?: Iterable<string>;
  converter?: NamConverterPort;
  close?: () => void | Promise<void>;
  now?: () => Date;
}

interface KeptNam {
  identity: string;
  name: string;
  isNew: boolean;
}

const NO_FLOOR = "Installing captures and IRs in Floor slots is not available in this live session yet.";

/** Implements the `liveLibraryFolder` helper in the live library service module. */
export function liveLibraryFolder(env: NodeJS.ProcessEnv = {}): string {
  const home = env.HOME || env.USERPROFILE || homedir();
  return join(dataFolder({ platform: process.platform, home, env }), "NAM Library");
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class LiveLibraryService implements LiveLibraryPort {
  readonly repository: LibraryRepository;
  private readonly iconRules?: IconRules;
  private readonly pickerGroups?: { label: string; ids: string[] }[];
  private readonly converter?: NamConverterPort;
  private readonly closer?: () => void | Promise<void>;
  private slots: LiveSlotsPort | null = null;

  /** Initializes the LiveLibraryService instance and its dependencies. */
  constructor(options: LiveLibraryOptions) {
    const known = options.knownIcons ? new Set(options.knownIcons) : null;
    this.repository = new LibraryRepository(options.folder, {
      ...(options.now ? { now: options.now } : {}),
      ...(known
        ? {
            /** Checks whether the repository already knows the icon identity. */
            isKnownIcon: (identity: string) => known.has(identity),
          }
        : {}),
      inspectWavPayload: inspectPayload,
    });
    this.iconRules = options.iconRules;
    this.pickerGroups = options.pickerGroups;
    this.converter = options.converter;
    this.closer = options.close;
  }

  /** Implements the `view` helper in the live library service module. */
  view(): DemoLibraryView {
    const uploaded = this.repository.uploadedPictures();
    return buildLibraryView(this.repository.entries(), {
      ...(this.iconRules ? { iconRules: this.iconRules } : {}),
      ...(this.pickerGroups ? { pickerGroups: this.pickerGroups } : {}),
      uploadedIcons: new Set(uploaded),
      uploadedPictures: this.pictureUris(uploaded),
    });
  }

  /** Picks the capture's automatic gear picture for a Floor-only store entry that has no local library row. */
  autoIcon = (name: string): string => (this.iconRules ? pickIcon(name, null, this.iconRules) : "");

  /** Implements the `messages` helper in the live library service module. */
  messages(): ServerMessage[] {
    return [libraryMessage(this.view())];
  }

  /** The live slots/capture port is attached once the worker has the session's editor. */
  attachSlots(slots: LiveSlotsPort | null): void {
    this.slots = slots;
  }

  /** Implements the `handle` operation. */
  handle(action: LiveLibraryAction, value: unknown): ServerMessage[] | Promise<ServerMessage[]> {
    if (this.slots) return this.slots.handle(action, value);
    return this.handleLocal(action, value);
  }

  /** Handles the local. */
  handleLocal(action: LiveLibraryAction, value: unknown): ServerMessage[] {
    if (action === "library") return this.libraryEdit(value);
    if (action === "levels" || action === "clear") return notice(NO_FLOOR);
    if (action === "prefs") return notice("Level preferences are not available in this live session yet.");
    return notice("That library action is not available in this live session.");
  }

  /** Returns the boot messages. */
  bootMessages(): ServerMessage[] {
    return this.slots?.bootMessages?.() ?? [];
  }

  /** Implements the `stateFields` helper in the live library service module. */
  stateFields(): Record<string, unknown> {
    return this.slots?.stateFields() ?? {};
  }

  /** Imports the NAM. */
  async importNam(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    const kept = this.keepNam(data, filename);
    if (Array.isArray(kept)) return kept;
    return [...this.messages(), ...(await this.conversion(kept, data))];
  }

  /** Imports the capture. */
  async importCapture(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    if (this.slots) return this.slots.importCapture(data, filename);
    const kept = this.keepNam(data, filename);
    if (Array.isArray(kept)) return kept;
    return [
      ...this.messages(),
      ...(await this.conversion(kept, data)),
      ...notice("Installing a capture in a Floor slot is not available in this live session yet."),
    ];
  }

  /** Imports the IR. */
  importIr(data: Uint8Array, filename: string): ServerMessage[] {
    if (this.slots) return this.slots.importIr(data, filename);
    const name = basename(filename || "impulse.wav");
    if (!name.toLowerCase().endsWith(".wav") || data.length === 0) {
      return notice("Choose a valid .wav impulse response.");
    }
    try {
      samplesFromWav(data);
    } catch (error) {
      return notice(`${name} is not a usable IR WAV: ${errorText(error)}`);
    }
    return notice(
      `${name} is a valid IR WAV, but installing it in a Floor slot is not available in this live session yet.`,
    );
  }

  /** Imports the picture. */
  importPicture(value: unknown): ServerMessage[] {
    if (!isRecord(value) || typeof value.id !== "string") {
      return notice("That capture was not found for this picture.");
    }
    if (value.data !== undefined && typeof value.data !== "string") return notice("Invalid image.");
    const data = base64Decode(typeof value.data === "string" ? value.data : "");
    if (!data) return notice("Invalid image.");
    if (!Object.prototype.hasOwnProperty.call(this.repository.readCatalog(), value.id)) {
      return notice("That capture was not found for this picture.");
    }
    try {
      this.repository.setIcon(value.id, this.repository.addPicture(data));
    } catch (error) {
      return notice(errorText(error));
    }
    return this.messages();
  }

  /** Exports the NAM. */
  exportNam(identity: string): [string, Uint8Array] | null {
    try {
      const entry = this.repository.entries()[identity];
      if (!entry) return null;
      const source = this.repository.sourcePath(identity, entry);
      const name = String(entry.name || "capture")
        .replace(/[/\\]/g, "_")
        .slice(0, 80);
      return [name + source.extension, new Uint8Array(readFileSync(source.path))];
    } catch {
      return null;
    }
  }

  /** Implements the `close` operation. */
  async close(): Promise<void> {
    await this.slots?.close?.();
    this.slots = null;
    await this.closer?.();
  }

  /** Implements the `pictureUris` helper in the live library service module. */
  private pictureUris(identities: readonly string[]): Record<string, string> {
    const pictures: Record<string, string> = {};
    for (const identity of identities) {
      const data = this.repository.pictures.read(identity);
      if (data) pictures[identity] = `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
    }
    return pictures;
  }

  /** Implements the `libraryEdit` helper in the live library service module. */
  private libraryEdit(value: unknown): ServerMessage[] {
    if (isRecord(value) && value.do === "openSource") {
      return notice("Opening a capture’s source page is not available in this live session yet.");
    }
    if (isRecord(value) && value.do === "removeMany") return this.removeMany(value.ids);
    const checked = checkedLibrary(value, this.repository.readCatalog());
    if (!checked) return notice("That library change is not available.");
    const [action, identity, choice] = checked;
    try {
      if (action === "iconDelete") this.repository.removePicture(String(choice));
      else if (identity) this.applyEdit(action, identity, choice);
      else return notice("That library change is not available.");
    } catch (error) {
      return notice(errorText(error));
    }
    return this.messages();
  }

  /** Removes each selected local capture, reporting every success or failure separately. */
  private removeMany(ids: unknown): ServerMessage[] {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      !ids.every((id) => typeof id === "string" && id.length > 0) ||
      new Set(ids).size !== ids.length
    ) {
      return notice("That capture selection is not available.");
    }
    const messages: ServerMessage[] = [];
    for (const id of ids as string[]) {
      const entry = this.repository.entries()[id];
      if (!entry) {
        messages.push(...notice(`“${id}” is no longer in the library.`));
        continue;
      }
      try {
        this.repository.remove(id);
        messages.push(
          ...notice(`Removed “${String(entry.name || "Capture")}” from this PC. The Floor was not changed.`),
        );
      } catch (error) {
        messages.push(...notice(`Could not remove “${String(entry.name || "Capture")}”: ${errorText(error)}`));
      }
    }
    return [...messages, ...this.messages()];
  }

  /** Applies the edit. */
  private applyEdit(action: string, identity: string, choice: unknown): void {
    if (action === "remove") this.repository.remove(identity);
    else if (action === "gear") this.repository.update(identity, { gear: String(choice) });
    else if (action === "instrument") this.repository.setInstrument(identity, String(choice));
    else if (action === "icon") this.repository.setIcon(identity, String(choice));
    else throw new Error("That library change is not available.");
  }

  /** Implements the `keepNam` helper in the live library service module. */
  private keepNam(data: Uint8Array, filename: string): KeptNam | ServerMessage[] {
    const name = basename(filename || "capture.nam");
    if (!name.toLowerCase().endsWith(".nam") || data.length === 0) {
      return notice("Choose a valid .nam file.");
    }
    try {
      checkNam(data);
    } catch (error) {
      return notice(`NAM file refused: ${errorText(error)}`);
    }
    try {
      const added = this.repository.addData(data, name, { source: "file" });
      return { identity: added.identity, name, isNew: added.isNew };
    } catch (error) {
      return notice(errorText(error));
    }
  }

  /** Implements the `conversion` helper in the live library service module. */
  private async conversion(kept: KeptNam, data: Uint8Array): Promise<ServerMessage[]> {
    const base = `${kept.name} was ${kept.isNew ? "added to" : "already in"} the NAM library.`;
    const converter = this.converter;
    if (!converter || !converter.available()) {
      return notice(`${base} Floor conversion is not available in this build; the capture is kept.`);
    }
    try {
      const wav = await converter.convert(data, kept.name);
      this.repository.registerPayloadId(kept.identity, inspectPayload(wav).contentId);
      return notice(`${base} Its Floor profile is ready.`);
    } catch (error) {
      return notice(`${base} It was not converted for the Floor. ${errorText(error)}`);
    }
  }
}
