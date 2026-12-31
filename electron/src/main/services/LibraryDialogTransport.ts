// The library dialog's local Workbench server calls and file uploads.

import fsp from "node:fs/promises";
import path from "node:path";

import type { ServerMessage } from "../../shared/protocol/messages";
import { MAX_IMPORT_BYTES, messagesFrom, notice } from "./libraryFiles";

export interface Reply {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export class LibraryTransport {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  /** Initializes the LibraryTransport instance and its dependencies. */
  constructor(fetchImpl: typeof fetch, baseUrl: string) {
    this.fetchImpl = fetchImpl;
    this.baseUrl = baseUrl;
  }

  /** Implements the `get` operation. */
  async get(route: string): Promise<Reply> {
    return (await this.fetchImpl(this.url(route))) as unknown as Reply;
  }

  /** Implements the `postJson` helper in the library dialog transport module. */
  async postJson(route: string, body: unknown): Promise<ServerMessage[]> {
    const response = (await this.fetchImpl(this.url(route), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })) as unknown as Reply;
    return this.readReply(response);
  }

  /** Implements the `postBytes` helper in the library dialog transport module. */
  async postBytes(route: string, data: Buffer): Promise<ServerMessage[]> {
    const response = (await this.fetchImpl(this.url(route), {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: data as unknown as BodyInit,
    })) as unknown as Reply;
    return this.readReply(response);
  }

  /** Implements the `uploadFiles` helper in the library dialog transport module. */
  async uploadFiles(filePaths: string[], route: string, extension: string, label: string): Promise<ServerMessage[]> {
    const messages: ServerMessage[] = [];
    for (const file of filePaths) messages.push(...(await this.uploadFile(file, route, extension, label)));
    return messages;
  }

  /** Posts bytes the caller already read once, keeping the desktop file read in the main service. */
  async uploadBytes(name: string, route: string, data: Uint8Array): Promise<ServerMessage[]> {
    const response = (await this.fetchImpl(this.url(`${route}?name=${encodeURIComponent(name)}`), {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: data as unknown as BodyInit,
    })) as unknown as Reply;
    return this.readReply(response);
  }

  /** Implements the `uploadFile` helper in the library dialog transport module. */
  private async uploadFile(file: string, route: string, extension: string, label: string): Promise<ServerMessage[]> {
    const name = path.basename(file);
    if (path.extname(name).toLowerCase() !== extension) return notice(`${name}: only ${label} can be imported here.`);
    try {
      const stat = await fsp.stat(file);
      if (!stat.isFile() || stat.size === 0) return notice(`${name}: the file is empty or unreadable.`);
      if (stat.size > MAX_IMPORT_BYTES) return notice(`${name}: the file is too large to import.`);
      return await this.postBytes(`${route}?name=${encodeURIComponent(name)}`, await fsp.readFile(file));
    } catch (error) {
      return notice(`${name} : ${(error as Error).message}`);
    }
  }

  /** Reads the reply. */
  private async readReply(response: Reply): Promise<ServerMessage[]> {
    if (!response.ok) return this.responseError(response);
    return messagesFrom(await response.json().catch(() => null));
  }

  /** Implements the `responseError` helper in the library dialog transport module. */
  private responseError(response: Reply): ServerMessage[] {
    return notice(
      response.status
        ? `The local Workbench server returned HTTP ${response.status}.`
        : "The local Workbench server refused the request.",
    );
  }

  /** Implements the `url` helper in the library dialog transport module. */
  private url(route: string): string {
    return new URL(route, this.baseUrl).href;
  }
}
