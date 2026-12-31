// The Workbench renderer served inside the Electron window at hxapp://app/. The in-process TypeScript host supplies
// the JSON API and its HX Edit/art assets; the renderer HTML, scripts, styles and pictures come from the app's build.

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
  bootConfig: unknown;
  localApi: { handle(request: Request): Promise<Response> | Response };
  readFileImpl?: (file: string) => Promise<Buffer>;
}

/** Implements the `pageFile` helper in the app protocol service module. */
export function pageFile(pathname: string): string {
  if (pathname === "/" || pathname === "/workbench.html") return "workbench.html";
  if (pathname === "/focus" || pathname === "/focus_view.html") return "focus_view.html";
  return pathname.replace(/^\/+/, "");
}

/** Implements the `rendererFile` helper in the app protocol service module. */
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

/** Implements the `notFound` helper in the app protocol service module. */
const notFound = (): Response =>
  new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

/** Build the hxapp handler: local renderer files, the boot-config script and the in-process API. */
export function createAppProtocol({
  rendererRoot,
  bootConfig,
  localApi,
  readFileImpl = fs.readFile,
}: AppProtocolOptions): (request: Request) => Promise<Response> {
  const root = path.resolve(rendererRoot);

  return async (request) => {
    try {
      const incoming = new URL(request.url);
      if (incoming.protocol !== `${APP_SCHEME}:` || incoming.hostname !== APP_HOST) return notFound();
      if (incoming.pathname === "/api/boot.js") return bootScript(bootConfig);
      if (incoming.pathname.startsWith("/api/") || incoming.pathname.startsWith("/assets/")) {
        return localApi.handle(request);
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

/** Implements the `bootScript` helper in the app protocol service module. */
function bootScript(bootConfig: unknown): Response {
  return new Response(`window.__HX_BOOT__ = ${JSON.stringify(bootConfig || {})};\n`, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": CSP,
    },
  });
}

/** Implements the `serveFile` helper in the app protocol service module. */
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

/** Checks whether the value is a missing file. */
function isMissingFile(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "EISDIR";
}

export class AppProtocolService {
  /** Initializes the AppProtocolService instance and its dependencies. */
  constructor(private readonly options: AppProtocolOptions) {}

  /** Implements the `handle` operation. */
  handle(request: Request): Promise<Response> {
    return createAppProtocol(this.options)(request);
  }
}
