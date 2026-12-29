// The TypeScript demo's local HTTP-shaped API: the same routes http_server.py answers, served straight from
// DemoSessionService inside the app protocol instead of a Python process.

import fs from "node:fs/promises";
import path from "node:path";

import type { ServerMessage } from "../../shared/protocol/messages";
import type { LocalSessionApi } from "./SessionApi";

const TYPES = new Map<string, string>([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".svg", "image/svg+xml"],
  [".json", "application/json; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".csv", "text/csv; charset=utf-8"],
]);
const NAM_PATH = /^\/api\/library\/([0-9a-f]{64})\.nam$/;
const MAX_NATIVE = 16 * 1024 * 1024;
const MAX_CAPTURE = 64 * 1024 * 1024;
const MAX_PICTURE = 6 * 1024 * 1024;
const MAX_ACTION = 64 * 1024;
const MAX_PRESET = 2 * 1024 * 1024;
const LIVE_ERROR = "the TypeScript demo session has no Helix connection";

export interface DemoApiOptions {
  session: LocalSessionApi;
  folders: Record<string, string>;
  liveError?: string;
  readFile?: (file: string) => Promise<Uint8Array>;
  bootConfig?: { demo: boolean; live: boolean };
  liveStatus?: () => unknown | Promise<unknown>;
  bootTransform?: (messages: ServerMessage[]) => ServerMessage[];
}

class BodyError extends Error {}

/** Implements the `notice` helper in the demo API service module. */
function notice(text: string): ServerMessage[] {
  return [{ type: "notice", text }];
}

/** Implements the `jsonResponse` helper in the demo API service module. */
function jsonResponse(value: unknown, status = 200, attachment?: string): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
  if (attachment) headers["Content-Disposition"] = `attachment; filename="${attachmentName(attachment)}"`;
  return new Response(JSON.stringify(value, null, 2), { status, headers });
}

/** Returns the attachment name. */
function attachmentName(name: string): string {
  return path.basename(name).replace(/[^A-Za-z0-9._ -]/g, "_");
}

/** Implements the `fileResponse` helper in the demo API service module. */
function fileResponse(data: Uint8Array, contentType: string, attachment?: string): Response {
  const headers: Record<string, string> = { "Content-Type": contentType, "Cache-Control": "no-store" };
  if (attachment) headers["Content-Disposition"] = `attachment; filename="${attachmentName(attachment)}"`;
  return new Response(new Uint8Array(data), { status: 200, headers });
}

/** Implements the `notFound` helper in the demo API service module. */
function notFound(): Response {
  return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

/** Implements the `contentTypeOf` helper in the demo API service module. */
function contentTypeOf(file: string): string {
  return TYPES.get(path.extname(file).toLowerCase()) ?? "application/octet-stream";
}

/** Implements the `insideFolder` helper in the demo API service module. */
function insideFolder(folder: string, relative: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relative);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes("\0")) return null;
  const file = path.resolve(folder, decoded);
  const inside = path.relative(path.resolve(folder), file);
  return inside && inside !== ".." && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside) ? file : null;
}

/** Reads the bytes. */
async function readBytes(request: Request, limit: number, message: string): Promise<Uint8Array> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    throw new BodyError(message);
  }
  if (bytes.length === 0 || bytes.length > limit) throw new BodyError(message);
  return bytes;
}

/** Reads the JSON bytes. */
function readJsonBytes(bytes: Uint8Array, message: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8").decode(bytes)) as unknown;
  } catch {
    throw new BodyError(message);
  }
}

export class DemoApiService {
  private readonly session: LocalSessionApi;
  private readonly folders: Record<string, string>;
  private readonly liveError: string;
  private readonly readFile: (file: string) => Promise<Uint8Array>;
  private readonly bootConfig: { demo: boolean; live: boolean };
  private readonly liveStatus: () => unknown | Promise<unknown>;
  private readonly bootTransform?: (messages: ServerMessage[]) => ServerMessage[];

  /** Initializes the DemoApiService instance and its dependencies. */
  constructor(options: DemoApiOptions) {
    this.session = options.session;
    this.folders = options.folders;
    this.liveError = options.liveError ?? LIVE_ERROR;
    this.readFile = options.readFile ?? ((file) => fs.readFile(file));
    this.bootConfig = options.bootConfig ?? { demo: true, live: false };
    this.liveStatus = options.liveStatus ?? (async () => ({ live: false, error: this.liveError }));
    this.bootTransform = options.bootTransform;
  }

  /** Implements the `handle` operation. */
  async handle(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/assets/")) return await this.asset(url.pathname);
      if (!url.pathname.startsWith("/api/")) return notFound();
      if (request.method === "GET" || request.method === "HEAD") return await this.getRoute(url);
      if (request.method === "POST") return await this.postRoute(url, request);
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD, POST" } });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return jsonResponse(notice(`The demo API failed: ${detail}`), 500);
    }
  }

  /** Returns the route. */
  private async getRoute(url: URL): Promise<Response> {
    if (url.pathname === "/api/boot") {
      const messages = await this.session.bootMessages();
      return jsonResponse(this.bootTransform ? this.bootTransform(messages) : messages);
    }
    if (url.pathname === "/api/config") return jsonResponse(this.bootConfig);
    if (url.pathname === "/api/live") return jsonResponse(await this.liveStatus());
    if (url.pathname === "/api/preset") return jsonResponse(await this.session.presetDocument());
    if (url.pathname === "/api/preset.json") {
      return jsonResponse(await this.session.presetDocument(), 200, "hx-edit-unbound-demo.json");
    }
    if (url.pathname === "/api/native/export.hls") return this.exportNative();
    const nam = NAM_PATH.exec(url.pathname);
    if (nam) return this.exportNam(nam[1] as string);
    return notFound();
  }

  /** Exports the native. */
  private async exportNative(): Promise<Response> {
    const found = await this.session.exportNativeData(".hls");
    if (!found) {
      return jsonResponse(notice("Import a native HLS, HLB or HLX file first, before the conservative export."), 409);
    }
    return fileResponse(found[1], "application/octet-stream", found[0]);
  }

  /** Exports the NAM. */
  private async exportNam(identity: string): Promise<Response> {
    const session = this.session;
    if (!session.exportNamData) return notFound();
    const found = await session.exportNamData(identity);
    if (!found) return notFound();
    return fileResponse(found[1], "application/octet-stream", found[0]);
  }

  /** Implements the `postRoute` helper in the demo API service module. */
  private async postRoute(url: URL, request: Request): Promise<Response> {
    try {
      return await this.postRouteUnchecked(url, request);
    } catch (error) {
      if (error instanceof BodyError) return jsonResponse(notice(error.message), 400);
      throw error;
    }
  }

  /** Implements the `postRouteUnchecked` helper in the demo API service module. */
  private async postRouteUnchecked(url: URL, request: Request): Promise<Response> {
    const name = url.searchParams.get("name");
    switch (url.pathname) {
      case "/api/native/import": {
        const body = await readBytes(request, MAX_NATIVE, "Invalid or oversized Helix container.");
        return jsonResponse(await this.session.importNativeData(body, name || "preset.hls"));
      }
      case "/api/library/import": {
        const body = await readBytes(request, MAX_CAPTURE, "Invalid or oversized NAM file.");
        const session = this.session;
        if (!session.importNamData) return notFound();
        return jsonResponse(await session.importNamData(body, name || "capture.nam"));
      }
      case "/api/library/capture": {
        const body = await readBytes(request, MAX_CAPTURE, "Invalid or oversized NAM file.");
        const session = this.session;
        if (!session.importCaptureData) return notFound();
        return jsonResponse(await session.importCaptureData(body, name || "capture.nam"));
      }
      case "/api/library/ir": {
        const body = await readBytes(request, MAX_CAPTURE, "Invalid or oversized IR file.");
        const session = this.session;
        if (!session.importIrData) return notFound();
        return jsonResponse(await session.importIrData(body, name || "impulse.wav"));
      }
      case "/api/library/picture": {
        const body = await readBytes(request, MAX_PICTURE, "Invalid image.");
        const session = this.session;
        if (!session.importDemoPicture) return notFound();
        return jsonResponse(await session.importDemoPicture(readJsonBytes(body, "Invalid image.")));
      }
      case "/api/action": {
        const body = await readBytes(request, MAX_ACTION, "Invalid demo request.");
        return jsonResponse(await this.session.handle(readJsonBytes(body, "Invalid demo request.")));
      }
      case "/api/preset": {
        const body = await readBytes(request, MAX_PRESET, "Invalid demo request.");
        return jsonResponse(await this.session.importDocument(readJsonBytes(body, "Invalid demo request.")));
      }
      default:
        return notFound();
    }
  }

  /** Implements the `asset` helper in the demo API service module. */
  private async asset(pathname: string): Promise<Response> {
    const match = /^\/assets\/([^/]+)\/(.+)$/.exec(pathname);
    if (!match) return notFound();
    const folder = this.folders[match[1] as string];
    if (!folder) return notFound();
    const file = insideFolder(folder, match[2] as string);
    if (!file) return notFound();
    try {
      const data = await this.readFile(file);
      return fileResponse(data, contentTypeOf(file));
    } catch {
      return notFound();
    }
  }
}
