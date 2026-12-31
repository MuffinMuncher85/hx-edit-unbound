// The read/prepare half of the live Floor port: state snapshots, readiness, the store and a transfer job.

import { dirname, join } from "node:path";

import { GEAR_CHOICES, gearChoice } from "../../../domain/backend/catalog/namCatalog";
import { lookView } from "../../../domain/backend/session/look";
import { notice } from "../../../domain/backend/session/messages";
import type { FloorPackState, FloorReadiness, FloorTransfer } from "../../../domain/backend/live/floor/types";
import type { LiveHost } from "../../../domain/backend/live/liveTypes";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { FloorFiles } from "./FloorFiles";
import type { FloorPackDownloads } from "./FloorPacks";
import { floorReadiness, floorToolScript } from "./FloorReadiness";
import { floorErrorState, installedOf, lookStore, setGearChoice, stringEnv } from "./FloorServiceSupport";
import { buildFloorState } from "./FloorState";
import { buildFloorStore, type FloorStoreResult } from "./FloorStoreBuilder";
import { floorToolEnvironment, type FloorToolAction } from "./FloorToolRunner";
import type { FloorTransferJob } from "./FloorTransferRunner";
import type { LiveFloorServiceOptions } from "./LiveFloorService";

const NO_CAPTURE_ART =
  "Gear art for captures isn't on this PC, so the send waits: without its full-size pictures the Floor would get the small 128 px icons. Art packs downloads it (36 MB).";

/** Implements the `serviceReadiness` helper in the floor service session module. */
export function serviceReadiness(options: LiveFloorServiceOptions, usbReady: boolean): FloorReadiness {
  return floorReadiness({
    settings: options.settings,
    env: options.env,
    floorArt: options.floorArt === true,
    toolRoots: options.toolRoots,
    python: options.runtime !== null,
    usb: usbReady,
  });
}

/** Implements the `serviceStore` helper in the floor service session module. */
export function serviceStore(options: LiveFloorServiceOptions, host: LiveHost, withModels: boolean): FloorStoreResult {
  return buildFloorStore({
    host,
    library: options.library,
    settings: options.settings,
    env: options.env,
    rendererRoot: options.rendererRoot,
    dataFolder: options.dataFolder,
    folders: options.folders,
    withModels,
  });
}

/** Returns the service state. */
export function serviceState(
  options: LiveFloorServiceOptions,
  files: FloorFiles,
  downloads: FloorPackDownloads,
  pending: boolean,
  last: FloorPackState | null,
  usbReady: boolean,
  launchedAt: number,
  transfer: FloorTransfer | null,
): FloorPackState {
  const host = options.currentHost();
  if (!host) {
    return { ...(last ?? floorErrorState("The live session is not open.", pending)), pending, transfer };
  }
  try {
    return { ...pageOf(options, files, downloads, usbReady, launchedAt, pending, host), transfer };
  } catch (error) {
    return { ...floorErrorState(error instanceof Error ? error.message : String(error), pending), transfer };
  }
}

/** Implements the `pageOf` helper in the floor service session module. */
function pageOf(
  options: LiveFloorServiceOptions,
  files: FloorFiles,
  downloads: FloorPackDownloads,
  usbReady: boolean,
  launchedAt: number,
  pending: boolean,
  host: LiveHost,
): FloorPackState {
  const store = serviceStore(options, host, false);
  return buildFloorState({
    settings: options.settings,
    readiness: serviceReadiness(options, usbReady),
    store,
    sent: files.sent(),
    seen: files.seen(),
    partial: files.partial(files.sentPath),
    restart: files.restartDue(),
    art: downloads.state(),
    installed: installedOf(options.dataFolder, store),
    launchedAt,
    pending,
  });
}

/** Implements the `prepareTransfer` helper in the floor service session module. */
export async function prepareTransfer(
  options: LiveFloorServiceOptions,
  action: FloorToolAction,
  host: LiveHost,
  readiness: FloorReadiness,
  files: FloorFiles,
): Promise<FloorTransferJob | ServerMessage[]> {
  const runtime = options.runtime;
  const script = floorToolScript(readiness);
  if (!runtime || !script) return notice("The Floor tools are not available.");
  const env = floorToolEnvironment({ ...process.env, ...stringEnv(options.env) }, { liveJson: readiness.liveJson });
  const job: FloorTransferJob = {
    action,
    command: runtime.command,
    script,
    recordPath: files.sentPath,
    env,
  };
  if (action === "status") return job;
  const store = serviceStore(options, host, action === "send");
  if (action === "send" && store.captures > 0 && !store.capturesReady) return notice(NO_CAPTURE_ART);
  const content = action === "look" ? lookStore(store.store, files.sent()) : store.store;
  await files.writeSend(content);
  return { ...job, storePath: files.sendPath };
}

/** Provides the React hook state and behavior for gear choice. */
export function useGearChoice(options: LiveFloorServiceOptions, choice: unknown): boolean {
  if (typeof choice !== "string" || !GEAR_CHOICES.includes(choice)) return false;
  setGearChoice(options.settings, choice, options.dataFolder);
  const host = options.currentHost();
  if (host) (host as LiveHost & { look?: Record<string, unknown> }).look = lookView(options.settings);
  return true;
}

/** Implements the `downloadCompleted` helper in the floor service session module. */
export function downloadCompleted(
  options: LiveFloorServiceOptions,
  state: {
    variant: string;
    running: boolean;
    error?: string | null;
    cancelled?: boolean;
    count?: number;
    folder?: string;
  },
  last: string | null,
): string | null {
  if (state.running || state.error || state.cancelled || state.variant === "captures" || !state.count) return null;
  if (last === state.variant) return null;
  if (state.variant !== "named" && state.variant !== "plain") return null;
  if (options.settings.showGearAs === undefined) {
    const choice = gearChoice(options.settings);
    options.settings.showGearAs = choice;
    options.settings.realNames = choice !== "helix-3d";
  }
  const current = options.settings.realGearArt;
  const kept = current && typeof current === "object" && (current as { variant?: unknown }).variant;
  const variant = kept === "named" || kept === "plain" ? kept : state.variant;
  const folder = state.folder ?? join(options.dataFolder, "art", "real-gear", state.variant);
  options.settings.realGearArt = { folder: dirname(folder), variant };
  return state.variant;
}
