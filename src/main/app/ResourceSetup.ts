// Finds HX Edit 3.82's catalog folder and remembers the player's choice for the TypeScript startup paths.

import type { DialogLike } from "./DialogLike";
import type { IConfigStore } from "../services/ConfigStore";
import type { IPathResolver } from "../services/PathResolver";

export interface ResourceSetupOptions {
  appName: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  paths: IPathResolver;
  configStore: IConfigStore;
  dialog: DialogLike;
}

export class ResourceSetup {
  /** Initializes the ResourceSetup instance and its dependencies. */
  constructor(private readonly options: ResourceSetupOptions) {}

  /** Implements the `resolve` operation. */
  async resolve(config: Record<string, unknown>): Promise<string | null> {
    const saved = typeof config.resources === "string" ? config.resources : null;
    const found = this.options.paths.findResources({
      override: this.options.env.HX_EDIT_UNBOUND_RESOURCES || saved,
      platform: this.options.platform,
      env: this.options.env,
    });
    return found ?? this.askForResources(config);
  }

  /** Implements the `askForResources` helper in the resource setup module. */
  private async askForResources(config: Record<string, unknown>): Promise<string | null> {
    const answer = await this.options.dialog.showMessageBox({
      type: "info",
      title: this.options.appName,
      message: "Find Line 6 HX Edit 3.82",
      detail: this.resourceDetail(),
      buttons: ["Choose Folder…", "Quit"],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer.response !== 0) return null;
    const picked = await this.options.dialog.showOpenDialog({
      title: "Choose HX Edit 3.82’s res folder",
      properties: ["openDirectory"],
    });
    if (picked.canceled || !picked.filePaths.length) return null;
    return this.acceptPickedResources(picked.filePaths[0] as string, config);
  }

  /** Implements the `acceptPickedResources` helper in the resource setup module. */
  private async acceptPickedResources(picked: string, config: Record<string, unknown>): Promise<string | null> {
    const folder = this.options.paths.normalizeResources(picked);
    if (folder) {
      this.options.configStore.save({ ...config, resources: folder });
      return folder;
    }
    await this.options.dialog.showMessageBox({
      type: "error",
      title: this.options.appName,
      message: "That folder is not HX Edit 3.82’s res folder",
      detail: "HelixModelDefs.bin, HX_ModelCatalog.bin and HelixControls.json were not found there.",
      buttons: ["OK"],
    });
    return null;
  }

  /** Implements the `resourceDetail` helper in the resource setup module. */
  private resourceDetail(): string {
    if (this.options.platform === "darwin") {
      return (
        "HX Edit Unbound reads the model catalog from Line 6 HX Edit 3.82 (HelixModelDefs.bin, " +
        "HX_ModelCatalog.bin and HelixControls.json).\n\n" +
        "It was not found in /Applications/Line6/HX Edit.app. Install HX Edit 3.82, or choose its “res” folder " +
        "(inside HX Edit.app › Contents › Resources) now."
      );
    }
    if (this.options.platform === "win32") {
      return (
        "HX Edit Unbound reads the model catalog from Line 6 HX Edit 3.82 (HelixModelDefs.bin, " +
        "HX_ModelCatalog.bin and HelixControls.json).\n\n" +
        "It was not found under C:\\Program Files (x86)\\Line6\\HX Edit\\res or " +
        "C:\\Program Files\\Line6\\HX Edit\\res. Install HX Edit 3.82, or choose its “res” folder now."
      );
    }
    return (
      "HX Edit Unbound reads the model catalog from Line 6 HX Edit 3.82 (HelixModelDefs.bin, " +
      "HX_ModelCatalog.bin and HelixControls.json).\n\n" +
      "Install HX Edit 3.82, or choose its “res” folder now."
    );
  }
}
