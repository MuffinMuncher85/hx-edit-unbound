// Small bridges between the live session, the Floor files and the Art-pack view model.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";

import { isRecord } from "../../../domain/backend/catalog/catalogRecord";
import type { FloorLookSettings, FloorPackState, FloorRecord } from "../../../domain/backend/live/floor/types";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { FloorLookState } from "../../../shared/types/floor";
import type { FloorStoreResult } from "./FloorStoreBuilder";
import type { LiveSlotService } from "../LiveSlotService";
import type { FloorInstalled } from "./FloorState";

/** Implements the `stringEnv` helper in the floor service support module. */
export function stringEnv(env: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) if (typeof value === "string") out[key] = value;
  return out;
}

/** Implements the `probeUsb` helper in the floor service support module. */
export function probeUsb(command: string | null): boolean {
  if (!command) return false;
  return spawnSync(command, ["-c", "import usb, libusb_package"], { stdio: "ignore", timeout: 5000 }).status === 0;
}

/** Returns the png count. */
function pngCount(folder: string): number {
  try {
    return readdirSync(folder).filter((name) => name.toLowerCase().endsWith(".png")).length;
  } catch {
    return 0;
  }
}

/** Returns the folder state. */
function folderState(folder: string): { installed: boolean; date?: string; count?: number } {
  const count = pngCount(folder);
  if (count === 0) return { installed: false };
  try {
    return { installed: true, date: new Date(statSync(folder).mtimeMs).toISOString().slice(0, 10), count };
  } catch {
    return { installed: true, count };
  }
}

/** Implements the `markGear` helper in the floor service support module. */
function markGear(named: { installed: boolean }, plain: { installed: boolean }, store: FloorStoreResult): void {
  if (!store.gearFolder || pngCount(store.gearFolder) === 0) return;
  const variant = basename(store.gearFolder);
  if (variant === "named") {
    named.installed = true;
    return;
  }
  if (variant === "plain") {
    plain.installed = true;
    return;
  }
  if (store.choice === "real-named") named.installed = true;
  if (store.choice === "real-plain") plain.installed = true;
}

/** Implements the `markOverlay` helper in the floor service support module. */
function markOverlay(
  named: { installed: boolean },
  plain: { installed: boolean },
  overlay: Record<string, unknown> | null,
): void {
  if (overlay?.["variant"] === "named") named.installed = true;
  if (overlay?.["variant"] === "plain") plain.installed = true;
}

/** Implements the `captureInstalled` helper in the floor service support module. */
function captureInstalled(dataFolder: string, store: FloorStoreResult): FloorInstalled["captures"] {
  const folder = join(dataFolder, "art", "nam-gear-art", "full");
  return {
    installed: store.captureSet,
    count: store.captureSetExpected,
    ...(store.captureSet && existsSync(folder)
      ? { date: new Date(statSync(folder).mtimeMs).toISOString().slice(0, 10) }
      : {}),
  };
}

/** Implements the `installedOf` helper in the floor service support module. */
export function installedOf(dataFolder: string, store: FloorStoreResult): FloorInstalled {
  const root = join(dataFolder, "art", "real-gear");
  const named = folderState(join(root, "named"));
  const plain = folderState(join(root, "plain"));
  const gear = isRecord(store.packsNow["gear"]) ? store.packsNow["gear"] : null;
  const overlay = isRecord(gear?.["overlay"]) ? gear["overlay"] : null;
  markGear(named, plain, store);
  markOverlay(named, plain, overlay);
  return { named, plain, captures: captureInstalled(dataFolder, store) };
}

/** Implements the `lookStore` helper in the floor service support module. */
export function lookStore(store: Record<string, unknown>, sent: FloorRecord | null): Record<string, unknown> {
  const captures = isRecord(sent?.["captures"]) ? sent["captures"] : null;
  if (isRecord(captures?.["set"])) return store;
  const nam = isRecord(store["nam"]) ? { ...store["nam"] } : {};
  delete nam["slots"];
  delete nam["set"];
  return { ...store, nam };
}

/** Returns the floor message. */
export function floorMessage(state: FloorPackState): ServerMessage[] {
  return [{ type: "floor", floor: state as unknown as FloorLookState }];
}

/** Returns the floor error state. */
export function floorErrorState(message: string, pending: boolean): FloorPackState {
  return {
    rows: [],
    headline: { key: "error", message },
    chip: null,
    ready: false,
    missing: [],
    pending,
  };
}

/** Sets the gear choice. */
export function setGearChoice(settings: FloorLookSettings, choice: string, dataFolder: string): void {
  settings.showGearAs = choice;
  settings.realNames = choice !== "helix-3d";
  if (choice !== "real-named" && choice !== "real-plain") return;
  const current = settings.realGearArt;
  let folder: string | null = null;
  if (isRecord(current) && typeof current["folder"] === "string") folder = current["folder"];
  if (typeof current === "string" && !current.trimStart().startsWith("{")) folder = current;
  settings.realGearArt = {
    folder: folder || join(dataFolder, "art", "real-gear"),
    variant: choice.slice(5),
  };
}

/** Implements the `refreshSlots` helper in the floor service support module. */
export function refreshSlots(slots: LiveSlotService | null): void {
  if (!slots) return;
  try {
    if (slots.sync()) slots.applyState();
  } catch {
    // The look still opens with the slots it last knew.
  }
}
