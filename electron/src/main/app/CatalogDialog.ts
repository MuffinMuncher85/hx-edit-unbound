// Native Main-process dialogs for catalog setup, migration, status and retry. No renderer filesystem access and
// no new IPC: every choice is made in a dialog owned by Main.

import type { FeatureReadiness } from "../../domain/backend/catalog/catalogReadiness";
import type { CatalogImportResult, ImportMode } from "../services/catalog/CatalogImporter";
import type { CatalogImporter } from "../services/catalog/CatalogImporter";
import type { CatalogStore } from "../services/catalog/CatalogStore";
import type { DialogLike } from "./DialogLike";

export interface CatalogDialogOptions {
  appName: string;
  dialog: DialogLike;
  store: CatalogStore;
  importer: CatalogImporter;
  /** Generation the running session already holds; a new activation is then for the next restart. */
  sessionGenerationId?: () => string | null;
  /** Called after any verified activation, so the legacy source setting can be cleared. */
  onActivated?: () => void;
}

export interface InteractiveImport {
  mode: ImportMode;
  /** A source selected by the caller, such as the remembered legacy folder; otherwise the picker is opened. */
  sourceDirectory?: string;
  /** Show the new-user explanation before the picker. */
  intro?: boolean;
}

const LABELS: Record<string, string> = {
  core: "Core",
  live: "Live",
  hlx: ".hlx import/export",
  floorArt: "Floor Art",
};

/** One line per capability: state plus the missing member names when it is unavailable. */
function readinessLines(readiness: readonly FeatureReadiness[]): string {
  return readiness
    .map((item) => {
      const name = LABELS[item.capability] ?? item.capability;
      return item.state === "available" ? `${name}: available` : `${name}: ${item.state} (${item.missing.join(", ")})`;
    })
    .join("\n");
}

export class CatalogDialog {
  constructor(private readonly options: CatalogDialogOptions) {}

  /** Ask for a source folder and import it, retrying after a rejection and reporting the true outcome. */
  async importInteractive(args: InteractiveImport): Promise<CatalogImportResult | null> {
    if (args.intro && !(await this.showIntro())) return null;
    let source: string | null | undefined = args.sourceDirectory;
    for (;;) {
      source = source ?? (await this.pickSource());
      if (!source && !(await this.reenterIntro(args.intro))) return null;
      if (!source) continue;
      const result = await this.options.importer.importCatalog({
        sourceDirectory: source,
        mode: args.mode,
        sessionGenerationId: this.options.sessionGenerationId?.() ?? null,
      });
      const next = await this.afterAttempt(result);
      if (next !== "retry") return next;
      source = undefined;
    }
  }

  /** After a cancelled picker on the new-user path, show the choice again; otherwise cancel. */
  private async reenterIntro(intro: boolean | undefined): Promise<boolean> {
    return intro === true ? await this.showIntro() : false;
  }

  /** Report one import outcome; "retry" means the user chose another source. */
  private async afterAttempt(result: CatalogImportResult): Promise<CatalogImportResult | "retry" | null> {
    if (result.state === "activated") {
      this.options.onActivated?.();
      return (await this.reportActivated(result)) ? "retry" : result;
    }
    return (await this.reportFailure(result)) ? "retry" : null;
  }

  /** The Catalog menu action: show per-capability readiness and offer an import or repair. */
  async showStatus(): Promise<void> {
    const active = await this.options.store.active();
    const detail =
      active.status === "valid"
        ? `HX Edit 3.82 reference data — managed catalog\n\n${readinessLines(active.loaded.readiness)}` +
          (active.loaded.pendingRestart ? "\n\nA new catalog is active. Restart the app to use it." : "")
        : active.status === "invalid"
          ? `The managed catalog could not be used: ${active.reason}\n\nImport or repair the catalog from an HX Edit 3.82 resource folder.`
          : "No catalog has been imported yet.";
    const answer = await this.options.dialog.showMessageBox({
      type: active.status === "valid" ? "info" : "error",
      title: this.options.appName,
      message: active.status === "none" ? "No catalog imported" : "HX Edit Unbound catalog",
      detail,
      buttons: ["Import or Repair…", "Close"],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer.response !== 0) return;
    await this.importInteractive({ mode: "repair" });
  }

  /** One-time migration offer for an existing direct-source setup; true means Migrate Now. */
  async offerMigration(): Promise<boolean> {
    const answer = await this.options.dialog.showMessageBox({
      type: "info",
      title: this.options.appName,
      message: "Import your existing HX Edit 3.82 reference data",
      detail:
        "HX Edit Unbound can copy its reference data once into the app's own storage, so HX Edit can be " +
        "removed later. Not Now keeps the current setup working.",
      buttons: ["Migrate Now", "Not Now"],
      defaultId: 0,
      cancelId: 1,
    });
    return answer.response === 0;
  }

  /** Report an unusable managed catalog and offer a managed repair; true means the user chose to repair. */
  async offerRepair(reason: string): Promise<boolean> {
    const answer = await this.options.dialog.showMessageBox({
      type: "error",
      title: this.options.appName,
      message: "The managed catalog could not be used",
      detail: `${reason}\n\nChoose an HX Edit 3.82 resource folder to import or repair the managed catalog.`,
      buttons: ["Import or Repair…", "Quit"],
      defaultId: 0,
      cancelId: 1,
    });
    return answer.response === 0;
  }

  /** New-user explanation: chooses a source or quits; a cancelled picker returns to the choice. */
  private async showIntro(): Promise<boolean> {
    const answer = await this.options.dialog.showMessageBox({
      type: "info",
      title: this.options.appName,
      message: "HX Edit Unbound needs the HX Edit 3.82 reference data",
      detail:
        "Choose your local HX Edit 3.82 resource folder once. Its catalog metadata is copied into " +
        "HX Edit Unbound's own app data, so you can remove HX Edit afterwards. No data is downloaded.",
      buttons: ["Choose Source…", "Quit"],
      defaultId: 0,
      cancelId: 1,
    });
    return answer.response === 0;
  }

  /** Open the native directory picker; null when the user cancels it. */
  private async pickSource(): Promise<string | null> {
    const picked = await this.options.dialog.showOpenDialog({
      title: "Choose HX Edit 3.82’s resource folder",
      properties: ["openDirectory"],
    });
    return picked.canceled || picked.filePaths.length === 0 ? null : (picked.filePaths[0] as string);
  }

  /** Report a verified activation; returns true when the user chooses to try another source. */
  private async reportActivated(result: CatalogImportResult): Promise<boolean> {
    const gaps = (result.readiness ?? []).some((item) => item.capability !== "core" && item.state !== "available");
    const lines = readinessLines(result.readiness ?? []);
    const restart = result.pendingRestart ? "\n\nA new catalog is active. Restart the app to use it." : "";
    const answer = await this.options.dialog.showMessageBox({
      type: "info",
      title: this.options.appName,
      message: gaps ? "Imported with gaps" : "Imported",
      detail: `${result.message}\n\n${lines}${restart}`,
      buttons: gaps ? ["Continue", "Choose Another Source…"] : ["OK"],
      defaultId: 0,
      cancelId: 0,
    });
    return gaps && answer.response === 1;
  }

  /** Report a rejected/failed/cancelled attempt; returns true when the user wants to choose another source. */
  private async reportFailure(result: CatalogImportResult): Promise<boolean> {
    const answer = await this.options.dialog.showMessageBox({
      type: "error",
      title: this.options.appName,
      message: "Catalog not imported",
      detail: result.message,
      buttons: ["Choose Another Source…", "Cancel"],
      defaultId: 0,
      cancelId: 1,
    });
    return answer.response === 0;
  }
}
