// The Workbench renderer served inside the Electron window at hxapp://app/. The local backend supplies the JSON API
// and its HX Edit/art assets; the renderer HTML, scripts, styles and pictures come from the app's own build.

import fs from "node:fs/promises";
import path from "node:path";

export const APP_SCHEME = "hxapp";
export const APP_HOST = "app";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const CSP =
  "default-src 'self' data:; connect-src 'self'; img-src 'self' data: blob:; media-src 'none'; object-src 'none'; frame-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:";

const TYPES = new Map<string, string>([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".csv", "text/csv; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".ico", "image/x-icon"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".ttf", "font/ttf"],
  [".otf", "font/otf"],
]);

export interface AppProtocolOptions {
  rendererRoot: string;
  backendUrl: string;
  bootConfig: unknown;
  /** When present, /api/* and /assets/* are answered here instead of proxied to the local Python server. */
  localApi?: { handle(request: Request): Promise<Response> | Response };
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  readFileImpl?: (file: string) => Promise<Buffer>;
}

export function pageFile(pathname: string): string {
  if (pathname === "/" || pathname === "/workbench.html") return "workbench.html";
  if (pathname === "/focus" || pathname === "/focus_view.html") return "focus_view.html";
  return pathname.replace(/^\/+/, "");
}

export function rendererFile(root: string, relative: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relative);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes("\0")) return null;
  const file = path.resolve(root, decoded);
  const inside = path.relative(root, file);
  return inside && inside !== ".." && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside) ? file : null;
}

const notFound = (): Response =>
  new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

/** Build the hxapp handler: local renderer files, the boot-config script and a narrow proxy to the local API. */
export function createAppProtocol({
  rendererRoot,
  backendUrl,
  bootConfig,
  localApi,
  fetchImpl = (url, init) => fetch(url, init),
  readFileImpl = fs.readFile,
}: AppProtocolOptions): (request: Request) => Promise<Response> {
  const root = path.resolve(rendererRoot);
  const backend = backendUrl ? new URL(backendUrl) : null;

  const proxy = async (request: Request): Promise<Response> => {
    if (!backend) return notFound();
    const incoming = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.delete("host");
    const init: RequestInit = { method: request.method, headers };
    if (!["GET", "HEAD"].includes(request.method)) init.body = await request.arrayBuffer();
    return fetchImpl(new URL(incoming.pathname + incoming.search, backend).href, init);
  };

  return async (request) => {
    try {
      const incoming = new URL(request.url);
      if (incoming.protocol !== `${APP_SCHEME}:` || incoming.hostname !== APP_HOST) return notFound();
      if (incoming.pathname === "/api/boot.js") return bootScript(bootConfig);
      if (incoming.pathname.startsWith("/api/") || incoming.pathname.startsWith("/assets/")) {
        return localApi ? localApi.handle(request) : proxy(request);
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return await serveFile(request, root, incoming.pathname, readFileImpl);
    } catch (error) {
      if (isMissingFile(error)) return notFound();
      return new Response("Internal error", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
  };
}

function bootScript(bootConfig: unknown): Response {
  return new Response(`window.__HX_BOOT__ = ${JSON.stringify(bootConfig || {})};\n`, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": CSP,
    },
  });
}

async function serveFile(
  request: Request,
  root: string,
  pathname: string,
  readFileImpl: AppProtocolOptions["readFileImpl"],
): Promise<Response> {
  const file = rendererFile(root, pageFile(pathname));
  if (!file) return notFound();
  const body = await readFileImpl!(file);
  return new Response(request.method === "HEAD" ? null : new Uint8Array(body), {
    headers: {
      "Content-Type": TYPES.get(path.extname(file).toLowerCase()) || "application/octet-stream",
      "Cache-Control": "no-store",
      "Content-Security-Policy": CSP,
    },
  });
}

function isMissingFile(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "EISDIR";
}

export class AppProtocolService {
  constructor(private readonly options: AppProtocolOptions) {}

  handle(request: Request): Promise<Response> {
    return createAppProtocol(this.options)(request);
  }
}
