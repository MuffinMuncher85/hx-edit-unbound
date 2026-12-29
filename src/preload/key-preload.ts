// The TONE3000 key window's preload (context isolated): the page only sees these four calls, and it never reads a
// saved key back — a saved key's value is never shown again once it is stored.

import { contextBridge, ipcRenderer } from "electron";

import { IPC_CHANNELS } from "../shared/ipc/channels";
import type { ToneKeyApi } from "../shared/ipc/preload-api";

const api: ToneKeyApi = {
  status: () => ipcRenderer.invoke(IPC_CHANNELS.keyStatus),
  save: (value) => ipcRenderer.invoke(IPC_CHANNELS.keySave, value),
  remove: () => ipcRenderer.invoke(IPC_CHANNELS.keyRemove),
  close: () => ipcRenderer.invoke(IPC_CHANNELS.keyClose),
};

contextBridge.exposeInMainWorld("hxToneKey", api);
