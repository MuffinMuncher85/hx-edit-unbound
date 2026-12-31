// Main-owned settings backup/restore dialogs and kept-settings inspection. File paths stay in Main; the renderer
// receives only a reviewed plan or a result, and no Floor write happens in this controller.

import path from "node:path";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import type { SettingsFileDialogRequest, SettingsFileDialogResult } from "../../shared/types/floorSettings";
import type { DialogAdapter } from "../services/LibraryDialogTypes";
import { FloorSettingsFiles, type SettingsFileDialog } from "../services/floor/FloorSettingsFiles";
import { FloorSettingsRecoveryService } from "../services/floor/FloorSettingsRecoveryService";
import type { IIpcController, IpcRouter } from "./IpcRouter";

/** The renderer-facing request is checked before it reaches a file dialog or the kept settings record. */
function isRequest(value: unknown): value is SettingsFileDialogRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as { do?: unknown; reading?: unknown };
  if (request.do !== "backup" && request.do !== "restore" && request.do !== "recovery") return false;
  if (!request.reading || typeof request.reading !== "object") return false;
  return Array.isArray((request.reading as { groups?: unknown }).groups);
}

/** Handles explicit backup, restore review and post-install recovery questions without writing Floor values. */
export class FloorSettingsIpcController implements IIpcController {
  constructor(
    private readonly getWindow: () => unknown,
    private readonly dialog: DialogAdapter,
    private readonly dataFolder: string,
    private readonly files = new FloorSettingsFiles(),
  ) {}

  /** Registers the one validated settings-file request. */
  register(router: IpcRouter): void {
    router.handle(IPC_CHANNELS.settingsFiles, async (event, request) => {
      if (!router.isFromWorkbench(event)) return { ok: false, reason: "This request is not from the editor." };
      if (!isRequest(request)) return { ok: false, reason: "The settings file request could not be read." };
      try {
        return await this.handle(request);
      } catch {
        return { ok: false, reason: "The settings file could not be read or written." };
      }
    });
  }

  /** Routes the validated request to a dialog, a review plan or the kept record. */
  private async handle(request: SettingsFileDialogRequest): Promise<SettingsFileDialogResult> {
    if (request.do === "backup") return this.backup(request);
    if (request.do === "restore") return this.restore(request);
    return this.recovery(request);
  }

  /** Exports the current Floor reading only after the user chooses a destination. */
  private async backup(
    request: Extract<SettingsFileDialogRequest, { do: "backup" }>,
  ): Promise<SettingsFileDialogResult> {
    const pathChosen = await this.files.chooseBackupPath(this.dialogAdapter());
    if (!pathChosen) return { ok: false, reason: "The backup dialog was cancelled." };
    const values = Object.fromEntries(
      request.reading.groups.flatMap((group) => group.rows).map((row) => [row.identifier, row.rawValue]),
    );
    await this.files.writeBackup(pathChosen, { version: 1, exportedAt: new Date().toISOString(), values });
    return { ok: true };
  }

  /** Reads a user-selected backup in Main and returns a review plan against the supplied fresh reading. */
  private async restore(
    request: Extract<SettingsFileDialogRequest, { do: "restore" }>,
  ): Promise<SettingsFileDialogResult> {
    const chosen = await this.files.chooseBackup(this.dialogAdapter());
    if (!chosen) return { ok: false, reason: "The restore dialog was cancelled." };
    const parsed = await this.files.readBackup(chosen);
    if (!parsed.ok)
      return {
        ok: false,
        reason:
          parsed.reason === "newer"
            ? "That settings file comes from a newer version of HX Edit Unbound."
            : "That settings file could not be read.",
      };
    return { ok: true, backup: parsed.backup, plan: this.files.planRestore(parsed.backup, request.reading) };
  }

  /** Checks the kept copy against a fresh reading; an absent or damaged copy simply offers nothing. */
  private async recovery(
    request: Extract<SettingsFileDialogRequest, { do: "recovery" }>,
  ): Promise<SettingsFileDialogResult> {
    const keptPath = path.join(this.dataFolder, "floor-settings.json");
    const decision = await new FloorSettingsRecoveryService(this.files).inspect(keptPath, request.reading);
    return decision.status === "reset" ? { ok: true, plan: decision.plan } : { ok: true };
  }

  /** Adapts the shared dialog adapter to the settings file service's windowless shape. */
  private dialogAdapter(): SettingsFileDialog {
    const window = this.getWindow();
    return {
      /** Opens the settings file picker in the Workbench window. */
      showOpenDialog: (options) => this.dialog.showOpenDialog(window, options as never),
      /** Opens the settings save dialog in the Workbench window. */
      showSaveDialog: (options) => this.dialog.showSaveDialog(window, options as never),
    };
  }
}

/** Registers the settings file controller with the application's already-built window, dialog and path adapters. */
export function registerSettingsIpc(
  router: IpcRouter,
  windowManager: { getMainWindow(): unknown },
  options: { dialog: DialogAdapter; paths: { dataFolder(): string } },
): void {
  router.register(
    new FloorSettingsIpcController(() => windowManager.getMainWindow(), options.dialog, options.paths.dataFolder()),
  );
}
