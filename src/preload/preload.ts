// The Workbench window's preload: the typed host contract exposed to the page as window.hxApi (and the legacy
// window.hxWebview alias). It resolves dropped File objects to desktop paths and forwards menu actions to subscribers.

import { contextBridge, ipcRenderer, webUtils } from "electron";

import { createBridge } from "./bridge";
import { IPC_CHANNELS } from "../shared/ipc/channels";
import type { MenuAction } from "../shared/ipc/contracts";
import type { MenuActionListener, WorkbenchApi } from "../shared/ipc/preload-api";
import type { ServerMessage } from "../shared/protocol/messages";

const pageOrigin = window.location.origin;
const baseUrl = pageOrigin && pageOrigin !== "null" ? pageOrigin : "hxapp://app";

const bridge = createBridge({
  baseUrl,
  invoke: (channel, payload) => ipcRenderer.invoke(channel, payload),
});

const menuListeners = new Set<MenuActionListener>();

function filePath(file: File): string | null {
  try {
    return webUtils.getPathForFile(file) || null;
  } catch {
    // Not a desktop file: the drop is ignored.
    return null;
  }
}

function droppedPaths(files: File[]): string[] {
  const paths: string[] = [];
  for (const file of Array.from(files || [])) {
    const found = filePath(file);
    if (found) paths.push(found);
  }
  return paths;
}

function exportPreset(): Promise<ServerMessage[]> {
  return Promise.resolve()
    .then(() => ipcRenderer.invoke(IPC_CHANNELS.savePreset) as Promise<unknown>)
    .then((messages) => bridge.deliver(messages))
    .catch((error) =>
      bridge.deliver([
        {
          type: "notice",
          text: `The preset could not be exported: ${(error as Error).message}`,
        },
      ]),
    );
}

function onMenuAction(listener: MenuActionListener): () => void {
  menuListeners.add(listener);
  return () => {
    menuListeners.delete(listener);
  };
}

const api: WorkbenchApi = {
  addEventListener(type, callback) {
    bridge.webview.addEventListener(type, callback);
  },
  removeEventListener(type, callback) {
    bridge.webview.removeEventListener(type, callback);
  },
  postMessage(raw) {
    bridge.webview.postMessage(raw);
  },
  importDrop(kind, files) {
    return bridge.dropFiles(kind, droppedPaths(files));
  },
  exportPreset,
  liveStatus() {
    return bridge.liveStatus();
  },
  reloadBoot() {
    return bridge.reloadBoot();
  },
  onMenuAction,
};

ipcRenderer.on(IPC_CHANNELS.messages, (_event, messages: unknown) => bridge.deliver(messages));
ipcRenderer.on(IPC_CHANNELS.action, (_event, action: MenuAction) => {
  for (const listener of Array.from(menuListeners)) listener(action);
});

contextBridge.exposeInMainWorld("hxApi", api);
// Compatibility alias for code and guard tests written against the pre-Phase-3 name.
contextBridge.exposeInMainWorld("hxWebview", api);

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", () => {
    void bridge.boot();
  });
else void bridge.boot();
