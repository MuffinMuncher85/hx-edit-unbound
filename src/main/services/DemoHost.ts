// Compose the TypeScript demo host: the catalog loader, the in-memory session, its native-container port and the
// local API service the app protocol and the main-process file dialogs share.

import { DemoSessionService } from "../../domain/backend";
import type { NamConverterPort, TonePort } from "../../domain/backend/session/types";
import { DemoApiService } from "./DemoApiService";
import { loadDemoCatalog, type DemoCatalogInput } from "./DemoCatalogLoader";
import { createNativeContainerAdapter } from "./NativeContainerAdapter";

export const TS_DEMO_BOOT = { demo: true, live: false } as const;
export const TS_LIVE_BOOT = { demo: false, live: true } as const;
/** The explicit gate that selects the TypeScript demo instead of the live session. */
export const TS_DEMO_ENV = "HX_UNBOUND_TS_DEMO";

export interface DemoHostOptions extends DemoCatalogInput {
  liveError?: string;
  namConverter?: NamConverterPort;
  toneFactory?: (session: DemoSessionService) => TonePort;
  bootConfig?: { demo: boolean; live: boolean };
  liveStatus?: () => unknown | Promise<unknown>;
  bootTransform?: (
    messages: import("../../shared/protocol/messages").ServerMessage[],
  ) => import("../../shared/protocol/messages").ServerMessage[];
}

export interface DemoHost {
  session: DemoSessionService;
  api: DemoApiService;
  folders: Record<string, string>;
}

/** Creates the demo host. */
export async function createDemoHost(options: DemoHostOptions): Promise<DemoHost> {
  const loaded = await loadDemoCatalog(options);
  const session = new DemoSessionService(loaded.catalog, {
    ...loaded.options,
    nativeContainer: createNativeContainerAdapter(),
    namConverter: options.namConverter,
  });
  if (options.toneFactory) session.tonePort = options.toneFactory(session);
  const folders: Record<string, string> = {};
  for (const [host, folder] of Object.entries(loaded.folders)) {
    if (folder) folders[host] = folder;
  }
  const api = new DemoApiService({
    session,
    folders,
    ...(options.liveError ? { liveError: options.liveError } : {}),
    ...(options.bootConfig ? { bootConfig: options.bootConfig } : {}),
    ...(options.liveStatus ? { liveStatus: options.liveStatus } : {}),
    ...(options.bootTransform ? { bootTransform: options.bootTransform } : {}),
  });
  return { session, api, folders };
}
