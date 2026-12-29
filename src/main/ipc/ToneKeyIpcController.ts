// The TONE3000 key window's four calls. The saved key is never read back across the context boundary.

import { IPC_CHANNELS } from "../../shared/ipc/channels";
import type { IToneKeyStore } from "../services/ToneKeyStore";
import type { IIpcController, IpcRouter } from "./IpcRouter";

export class ToneKeyIpcController implements IIpcController {
  /** Initializes the ToneKeyIpcController instance and its dependencies. */
  constructor(
    private readonly live: Pick<IToneKeyStore, "keyFile" | "keySaved" | "validKey" | "writeKey" | "removeKey">,
  ) {}

  /** Implements the `register` operation. */
  register(router: IpcRouter): void {
    router.handle(IPC_CHANNELS.keyStatus, (event) =>
      router.isFromKeyWindow(event) ? { file: this.live.keyFile(), saved: this.live.keySaved() } : null,
    );
    router.handle(IPC_CHANNELS.keySave, (event, value) => {
      if (!router.isFromKeyWindow(event)) return { ok: false, error: "Not allowed." };
      const text = typeof value === "string" ? value.trim() : "";
      if (!this.live.validKey(text)) {
        return { ok: false, error: "Enter a Publishable Key beginning with t3k_pub_ (never a Secret Key)." };
      }
      try {
        this.live.writeKey(text);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: (error as Error).message };
      }
    });
    router.handle(IPC_CHANNELS.keyRemove, (event) => {
      if (!router.isFromKeyWindow(event)) return { ok: false, error: "Not allowed." };
      this.live.removeKey();
      return { ok: true };
    });
    router.handle(IPC_CHANNELS.keyClose, (event) => {
      if (router.isFromKeyWindow(event)) router.keyWindow()?.close?.();
      return true;
    });
  }
}
