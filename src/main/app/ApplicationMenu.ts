// Builds the Application menu's action table from the window, library and shell ports.

import type { Shell } from "electron";

import type { MenuAction } from "../../shared/ipc/contracts";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { ILibraryDialogService } from "../services/LibraryDialogService";
import { notice } from "../services/libraryFiles";
import type { IPathResolver } from "../services/PathResolver";
import { openWebExternal, revealDataFolder } from "./ApplicationShell";
import type { MenuActions } from "./MenuBuilder";

export interface ApplicationMenuDeps {
  getLibrary(): ILibraryDialogService | null;
  sendPageAction(action: MenuAction): Promise<void> | void;
  openKeyWindow(): void;
  sendMessages(messages: ServerMessage[]): ServerMessage[];
  paths: IPathResolver;
  shell: Pick<Shell, "openExternal" | "openPath">;
  docsUrl: string;
  projectUrl: string;
}

function libraryReader(deps: ApplicationMenuDeps): () => ILibraryDialogService {
  return () => {
    const library = deps.getLibrary();
    if (!library) throw new Error("The library is not ready.");
    return library;
  };
}

function messageSender(deps: ApplicationMenuDeps): (work: () => Promise<ServerMessage[]>) => Promise<ServerMessage[]> {
  return (work) =>
    Promise.resolve()
      .then(work)
      .then((messages) => deps.sendMessages(messages))
      .catch((error) => deps.sendMessages(notice((error as Error).message)));
}

export function applicationMenuActions(deps: ApplicationMenuDeps): MenuActions {
  const library = libraryReader(deps);
  const tool = messageSender(deps);
  return {
    importNam: () => tool(() => library().choose({ kind: "nam" })),
    importNamFolder: () => tool(() => library().choose({ kind: "namFolder" })),
    openNative: () => tool(() => library().openNative()),
    importJson: () => tool(() => library().importJson()),
    exportPreset: () => tool(() => library().exportPreset()),
    exportHls: () => tool(() => library().exportHls()),
    tuner: () => deps.sendPageAction("tuner"),
    toneKey: () => deps.openKeyWindow(),
    revealData: () => revealDataFolder(deps.paths, deps.shell),
    nextPreset: () => deps.sendPageAction("nextPreset"),
    reloadFloor: () => deps.sendPageAction("reloadFloor"),
    openDocs: () => openWebExternal(deps.shell, deps.docsUrl),
    openProject: () => openWebExternal(deps.shell, deps.projectUrl),
  };
}
