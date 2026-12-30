// The one narrow legacy lookup used only to offer migration to an existing direct-source setup. Normal managed
// startup never calls this module.

import type { IPathResolver } from "../services/PathResolver";

export interface LegacyCatalogSourceOptions {
  config: Record<string, unknown>;
  paths: IPathResolver;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
}

/** The remembered, overridden or previously installed HX Edit 3.82 resource folder, when one exists. */
export function legacyCatalogSource(options: LegacyCatalogSourceOptions): string | null {
  const saved = typeof options.config.resources === "string" ? options.config.resources : null;
  return options.paths.findResources({
    override: options.env.HX_EDIT_UNBOUND_RESOURCES || saved,
    platform: options.platform,
    env: options.env,
  });
}
