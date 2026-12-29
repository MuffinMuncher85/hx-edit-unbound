// The live USB session hosted in the USB worker: it reads HX Edit's catalog, opens the editor over the
// blocking transfer bridge and answers the typed live-worker requests from the main-process client.

import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { loadMessagePack } from "../../domain/backend/catalog";
import {
  createLiveNativePort,
  liveHlxSources,
  LiveSessionService,
  modelDefaults,
  symbolEntries,
} from "../../domain/backend/live";
import type {
  LiveWorkerOpenOptions,
  LiveWorkerOpenResult,
  LiveWorkerRequest,
  LiveWorkerResponse,
} from "../../domain/backend/live/liveWorkerProtocol";
import { liveWorkerFailure, liveWorkerSuccess } from "../../domain/backend/live/liveWorkerProtocol";
import { Editor } from "../../domain/backend/usb/editor";
import { loadDemoCatalog } from "../services/DemoCatalogLoader";
import { createLiveNamConverter } from "../services/LiveLibraryConverter";
import { LiveLibraryService, liveLibraryFolder } from "../services/LiveLibraryService";
import { LiveSlotService } from "../services/LiveSlotService";
import { createLiveToneHost, type LiveToneHost } from "../services/LiveToneHost";
import { ToneKeyStore } from "../services/ToneKeyStore";
import { UsbTransferBridge } from "./UsbTransferBridge";

/** The browser capability the worker entry point bridges to the main process. */
export interface LiveWorkerBrowser {
  open(url: string): Promise<boolean>;
  cancelPending(): void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function foldersFrom(loaded: { folders: Partial<Record<string, string>> }): Record<string, string> {
  const folders: Record<string, string> = {};
  for (const [host, folder] of Object.entries(loaded.folders)) {
    if (typeof folder === "string" && folder) folders[host] = folder;
  }
  return folders;
}

function toEnv(env: Record<string, string | undefined> | undefined): NodeJS.ProcessEnv {
  if (env === undefined) return {};
  return { ...env };
}

function resourceText(resources: string, name: string): string | undefined {
  try {
    return readFileSync(path.join(resources, name), "utf8");
  } catch {
    return undefined;
  }
}

function liveLibrary(
  loaded: Awaited<ReturnType<typeof loadDemoCatalog>>,
  options: LiveWorkerOpenOptions,
  converter: ReturnType<typeof createLiveNamConverter>,
): LiveLibraryService {
  const env = toEnv(options.env);
  const rules = loaded.options.iconRules;
  return new LiveLibraryService({
    folder: liveLibraryFolder(env),
    ...(rules ? { iconRules: rules, pickerGroups: loaded.options.pickerGroups, knownIcons: rules.iconIds } : {}),
    ...(converter ? { converter: converter.converter, close: converter.close } : {}),
  });
}

function liveToneHost(
  library: LiveLibraryService,
  options: LiveWorkerOpenOptions,
  converter: ReturnType<typeof createLiveNamConverter>,
  browser: LiveWorkerBrowser | undefined,
): LiveToneHost {
  const env = toEnv(options.env);
  const keyStore = new ToneKeyStore({
    env,
    platform: process.platform,
    home: env.HOME || env.USERPROFILE || homedir(),
  });
  return createLiveToneHost(library.repository, {
    keyStore,
    openBrowser: async (url) => (browser ? await browser.open(url) : false),
    ...(converter ? { converter: converter.converter } : {}),
  });
}

export class LiveSessionWorker {
  private session: LiveSessionService | null = null;
  private library: LiveLibraryService | null = null;
  private tone: LiveToneHost | null = null;
  private bridge: UsbTransferBridge | null = null;
  private boot: LiveWorkerOpenResult["boot"] = [];

  constructor(private readonly browser?: LiveWorkerBrowser) {}

  async answer(request: LiveWorkerRequest): Promise<LiveWorkerResponse> {
    try {
      const payload = await this.dispatch(request);
      return liveWorkerSuccess(request.id, request.method, payload);
    } catch (error) {
      return liveWorkerFailure(request.id, request.method, "LIVE_ERROR", errorText(error));
    }
  }

  private async dispatch(request: LiveWorkerRequest): Promise<unknown> {
    switch (request.method) {
      case "open":
        return this.open(request.options);
      case "ask":
        return this.requireSession().handle(request.request);
      case "poll":
        return this.requireSession().pollMessages();
      case "preset":
        return this.requireSession().presetDocument();
      case "import-document":
        return this.requireSession().importDocument(request.document);
      case "import-native":
        return this.requireSession().importNativeData(request.data, request.filename);
      case "import-nam":
        return this.requireLibrary().importNam(request.data, request.filename);
      case "import-capture":
        return this.requireLibrary().importCapture(request.data, request.filename);
      case "import-ir":
        return this.requireLibrary().importIr(request.data, request.filename);
      case "import-picture":
        return this.requireLibrary().importPicture(request.value);
      case "export-native":
        return this.requireSession().exportNativeData(request.suffix);
      case "export-nam":
        return this.requireLibrary().exportNam(request.identity);
      case "library-view":
        return this.requireLibrary().view();
      case "status":
        return this.requireSession().deviceStatus();
      case "close": {
        await this.close();
        return null;
      }
    }
  }

  private requireSession(): LiveSessionService {
    if (this.session === null) throw new Error("The live session is not open.");
    return this.session;
  }

  private requireLibrary(): LiveLibraryService {
    if (this.library === null) throw new Error("The live library is not open.");
    return this.library;
  }

  private async open(options: LiveWorkerOpenOptions): Promise<LiveWorkerOpenResult> {
    await this.close();
    const loaded = await loadDemoCatalog({
      resources: options.resources,
      rendererRoot: options.rendererRoot,
      ...(options.backendRoot ? { backendRoot: options.backendRoot } : {}),
      env: toEnv(options.env),
    });
    const converter = createLiveNamConverter({
      env: toEnv(options.env),
      ...(options.backendRoot ? { backendRoot: options.backendRoot } : {}),
    });
    const library = liveLibrary(loaded, options, converter);
    const tone = liveToneHost(library, options, converter, this.browser);
    const bridge = new UsbTransferBridge();
    this.library = library;
    this.tone = tone;
    try {
      return await this.openWithBridge(loaded, bridge, options.resources, library, tone, converter);
    } catch (error) {
      try {
        bridge.close();
      } catch {
        // The transfer worker may already be gone.
      }
      await this.close();
      throw error;
    }
  }

  private async openWithBridge(
    loaded: Awaited<ReturnType<typeof loadDemoCatalog>>,
    bridge: UsbTransferBridge,
    resources: string,
    library: LiveLibraryService,
    tone: LiveToneHost,
    converter: ReturnType<typeof createLiveNamConverter>,
  ): Promise<LiveWorkerOpenResult> {
    bridge.connect();
    bridge.purge(0.3);
    const trace = (line: string): void => console.error(line);
    const editor = new Editor({ link: bridge, trace });
    const symbols = symbolEntries(JSON.parse(await fs.readFile(path.join(resources, "Helix.sym"), "utf8")));
    const definitions = loadMessagePack(await fs.readFile(path.join(resources, "HelixModelDefs.bin")), {
      cleanStrings: true,
    });
    const native = createLiveNativePort({
      sources: liveHlxSources((name) => resourceText(resources, name)),
    });
    const session = new LiveSessionService(loaded.catalog, {
      ...loaded.options,
      editor,
      symbolEntries: symbols,
      defaults: modelDefaults(definitions),
      trace,
      ports: { library, native, tone: tone.port },
    });
    const slots = new LiveSlotService({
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
    library.attachSlots(slots);
    this.session = session;
    this.bridge = bridge;
    this.boot = session.bootMessages();
    return { folders: foldersFrom(loaded), boot: this.boot };
  }

  private async close(): Promise<void> {
    const session = this.session;
    const library = this.library;
    const tone = this.tone;
    this.session = null;
    this.library = null;
    this.tone = null;
    this.boot = [];
    if (tone !== null) {
      this.browser?.cancelPending();
      try {
        await tone.close();
      } catch {
        // The selection already ended or the worker is going away.
      }
    }
    if (session !== null) {
      try {
        session.dispose();
      } catch {
        // The unit or the transfer worker may already be gone.
      }
    }
    if (library !== null) {
      try {
        await library.close();
      } catch {
        // The NAM sidecar may already be gone; closing is best effort.
      }
    }
    const bridge = this.bridge;
    this.bridge = null;
    if (bridge !== null) {
      try {
        bridge.close();
      } catch {
        // The transfer worker may already be gone.
      }
    }
  }
}
