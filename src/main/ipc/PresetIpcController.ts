// The main-window preset export command (the Save button and the menu both reach it through the same service).

import { IPC_CHANNELS } from "../../shared/ipc/channels";
import { notice } from "../services/libraryFiles";
import type { ILibraryDialogService } from "../services/LibraryDialogService";
import type { IIpcController, IpcRouter } from "./IpcRouter";

export class PresetIpcController implements IIpcController {
  constructor(private readonly getLibrary: () => ILibraryDialogService | null) {}

  register(router: IpcRouter): void {
    router.handle(IPC_CHANNELS.savePreset, (event) => {
      if (!router.isFromWorkbench(event)) return [];
      const library = this.getLibrary();
      if (!library) return notice("The library is not ready.");
      return library.exportPreset().catch((error) => notice((error as Error).message));
    });
  }
}
