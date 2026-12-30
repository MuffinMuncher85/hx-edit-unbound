// Opens the USB editor/session and its slot service over an already connected transfer bridge.

import fs from "node:fs/promises";
import path from "node:path";

import { loadMessagePack } from "../../domain/backend/catalog";
import {
  createLiveNativePort,
  liveHlxSources,
  LiveSessionService,
  modelDefaults,
  symbolEntries,
} from "../../domain/backend/live";
import { Editor } from "../../domain/backend/usb/editor";
import type { LiveScheduler } from "../../domain/backend/live/liveSyncTypes";
import { createLiveSyncTrace } from "../../domain/backend/live/liveSyncTrace";
import type { LiveFloorService } from "../services/floor/LiveFloorService";
import type { LiveNamConverter } from "../services/LiveLibraryConverter";
import type { LiveLibraryService } from "../services/LiveLibraryService";
import type { LiveToneHost } from "../services/LiveToneHost";
import { LiveSlotService } from "../services/LiveSlotService";
import { resourceText } from "./LiveWorkerSupport";
import { UsbTransferBridge } from "./UsbTransferBridge";

export interface LiveHardwareBuildOptions {
  bridge: UsbTransferBridge;
  loaded: Awaited<ReturnType<typeof import("../services/DemoCatalogLoader").loadDemoCatalog>>;
  resources: string;
  hlx: boolean;
  library: LiveLibraryService;
  tone: LiveToneHost;
  floor: LiveFloorService;
  converter: LiveNamConverter | undefined;
  saveSettings: (settings: Record<string, unknown>) => void;
}

/** Runs control queue wakes on the worker's event loop without keeping the process alive. */
const WORKER_SCHEDULER: LiveScheduler = {
  schedule: (callback) => {
    const timer = setTimeout(callback, 0);
    timer.unref?.();
    return () => clearTimeout(timer);
  },
};

/** Creates the editor session. */
async function createEditorSession(options: LiveHardwareBuildOptions): Promise<LiveSessionService> {
  /** Implements the `trace` helper in the live worker hardware module. */
  const trace = (line: string): void => console.error(line);
  const syncTrace = createLiveSyncTrace(process.env.HX_UNBOUND_LIVE_TRACE === "1", trace);
  const editor = new Editor({ link: options.bridge, trace });
  const symbols = symbolEntries(JSON.parse(await fs.readFile(path.join(options.resources, "Helix.sym"), "utf8")));
  const definitions = loadMessagePack(await fs.readFile(path.join(options.resources, "HelixModelDefs.bin")), {
    cleanStrings: true,
  });
  const native = createLiveNativePort({
    sources: options.hlx ? liveHlxSources((name) => resourceText(options.resources, name)) : {},
  });
  return new LiveSessionService(options.loaded.catalog, {
    ...options.loaded.options,
    editor,
    symbolEntries: symbols,
    defaults: modelDefaults(definitions),
    trace,
    scheduler: WORKER_SCHEDULER,
    syncTrace,
    ports: {
      library: options.library,
      native,
      tone: options.tone.port,
      floor: options.floor,
      settings: { save: options.saveSettings },
    },
  });
}

/** Creates the slots. */
function createSlots(
  session: LiveSessionService,
  library: LiveLibraryService,
  converter: LiveNamConverter | undefined,
): LiveSlotService {
  return new LiveSlotService({
    host: session,
    library,
    ...(converter
      ? {
          converter: converter.converter,
          processor: converter.processor,
          converterPath: converter.converterPath,
          requirementsPath: converter.requirementsPath,
          env: converter.env,
        }
      : {}),
  });
}

/** Builds the live hardware. */
async function buildLiveHardware(
  options: LiveHardwareBuildOptions,
): Promise<{ session: LiveSessionService; slots: LiveSlotService }> {
  const session = await createEditorSession(options);
  return { session, slots: createSlots(session, options.library, options.converter) };
}

/** Starts the live hardware. */
export async function startLiveHardware(
  options: Omit<LiveHardwareBuildOptions, "bridge">,
): Promise<{ bridge: UsbTransferBridge; session: LiveSessionService; slots: LiveSlotService }> {
  const bridge = new UsbTransferBridge();
  try {
    bridge.connect();
    bridge.purge(0.3);
    const hardware = await buildLiveHardware({ ...options, bridge });
    return { bridge, ...hardware };
  } catch (error) {
    try {
      bridge.close();
    } catch {
      // The transfer worker may already be gone.
    }
    throw error;
  }
}
