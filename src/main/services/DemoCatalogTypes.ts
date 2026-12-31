// The demo catalog loader's input and output shapes.

import type { DemoSessionOptions, SessionCatalog } from "../../domain/backend";
import type { FocusHost } from "../../domain/backend/catalog";

export interface DemoCatalogInput {
  /** HX Edit 3.82's res folder. */
  resources: string;
  /** The renderer source assets (src/renderer in a checkout, the unpacked app copy when packaged). */
  rendererRoot: string;
  /** The backend folder, for an optional art pack beside it. */
  backendRoot?: string;
  /** The application's data folder, which holds downloaded art packs. */
  dataFolder?: string;
  settings?: unknown;
  env?: NodeJS.ProcessEnv;
}

export interface LoadedDemoCatalog {
  catalog: SessionCatalog;
  options: DemoSessionOptions;
  folders: Partial<Record<FocusHost, string>>;
}
