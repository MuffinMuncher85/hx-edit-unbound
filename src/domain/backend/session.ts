// The session boundary the migrated backend implements. Both the offline demo and the live USB session
// speak page asks in and messages out; the caller (Main or a worker) owns transport and lifecycle.

import type { ServerMessage } from "../../shared/protocol/messages";

export interface SessionRequest {
  name: string;
  value?: unknown;
}

export interface ISessionService {
  readonly kind: "demo" | "live";
  bootMessages(): ServerMessage[] | Promise<ServerMessage[]>;
  handle(request: unknown): ServerMessage[] | Promise<ServerMessage[]>;
  pollMessages(): ServerMessage[];
  push(...messages: ServerMessage[]): void;
  dispose(): void | Promise<void>;
}
