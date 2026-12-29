// The main-window file commands: app dialogs and dropped files are forwarded to the current library service.

import { IPC_CHANNELS } from "../../shared/ipc/channels";
import { notice } from "../services/libraryFiles";
import type { ILibraryDialogService } from "../services/LibraryDialogService";
import type { IIpcController, IpcRouter } from "./IpcRouter";

export class LibraryIpcController implements IIpcController {
  /** Initializes the LibraryIpcController instance and its dependencies. */
  constructor(private readonly getLibrary: () => ILibraryDialogService | null) {}

  /** Implements the `register` operation. */
  register(router: IpcRouter): void {
    router.handle(IPC_CHANNELS.choose, (event, choice) => {
      if (!router.isFromWorkbench(event)) return [];
      const library = this.getLibrary();
      if (!library) return notice("The library is not ready.");
      return library.choose(choice).catch((error) => notice((error as Error).message));
    });
    router.handle(IPC_CHANNELS.drop, (event, request) => {
      if (!router.isFromWorkbench(event)) return [];
      const library = this.getLibrary();
      if (!library) return notice("The library is not ready.");
      return library.importDropped(request).catch((error) => notice((error as Error).message));
    });
  }
}
