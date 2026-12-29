// The page's session IPC: boot state, page asks and the Helix live status come from the in-process TypeScript API.

import { IPC_CHANNELS } from "../../shared/ipc/channels";
import type { CommandRequest } from "../../shared/ipc/contracts";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveStatus } from "../../shared/types/app";
import { messagesFrom, notice } from "../services/libraryFiles";
import type { IIpcController, IpcRouter } from "./IpcRouter";

const LOCAL_ORIGIN = "http://hxapp.local/";

export interface SessionRequestApi {
  handle(request: Request): Promise<Response> | Response;
}

export interface SessionIpcControllerOptions {
  getLocalApi: () => SessionRequestApi | null;
}

export class SessionIpcController implements IIpcController {
  /** Initializes the SessionIpcController instance and its dependencies. */
  constructor(private readonly options: SessionIpcControllerOptions) {}

  /** Implements the `register` operation. */
  register(router: IpcRouter): void {
    router.handle(IPC_CHANNELS.boot, (event) => (router.isFromWorkbench(event) ? this.boot() : []));
    router.handle(IPC_CHANNELS.command, (event, request) =>
      router.isFromWorkbench(event) ? this.command(request) : [],
    );
    router.handle(IPC_CHANNELS.liveStatus, (event) =>
      router.isFromWorkbench(event) ? this.liveStatus() : { live: false },
    );
  }

  /** Implements the `boot` helper in the session ipc controller module. */
  private async boot(): Promise<ServerMessage[]> {
    try {
      return await this.readMessages(await this.request("/api/boot"));
    } catch (error) {
      return failureNotice(error);
    }
  }

  /** Implements the `command` helper in the session ipc controller module. */
  private async command(request: CommandRequest): Promise<ServerMessage[]> {
    try {
      const response = await this.request("/api/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      return await this.readMessages(response);
    } catch (error) {
      return failureNotice(error);
    }
  }

  /** Implements the `liveStatus` helper in the session ipc controller module. */
  private async liveStatus(): Promise<LiveStatus> {
    try {
      const response = await this.request("/api/live");
      if (!response.ok) return { live: false, error: `the live status route returned HTTP ${response.status}` };
      const status = await response.json();
      return status && typeof status === "object" ? (status as LiveStatus) : { live: false };
    } catch (error) {
      return { live: false, error: messageOf(error) || "the unit is not answering" };
    }
  }

  /** Implements the `request` helper in the session ipc controller module. */
  private async request(route: string, init?: RequestInit): Promise<Response> {
    const localApi = this.options.getLocalApi();
    if (!localApi) throw new Error("The Workbench session is not ready.");
    return localApi.handle(new Request(new URL(route, LOCAL_ORIGIN).href, init));
  }

  /** Reads the messages. */
  private async readMessages(response: Response): Promise<ServerMessage[]> {
    if (!response.ok) return notice(`The Workbench session returned HTTP ${response.status}.`);
    return messagesFrom(await response.json());
  }
}

/** Implements the `messageOf` helper in the session ipc controller module. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message.trim() : "";
}

/** Implements the `failureNotice` helper in the session ipc controller module. */
function failureNotice(error: unknown): ServerMessage[] {
  const detail = messageOf(error);
  return notice(
    detail ? `The Workbench session is not responding: ${detail}` : "The Workbench session is not responding.",
  );
}
