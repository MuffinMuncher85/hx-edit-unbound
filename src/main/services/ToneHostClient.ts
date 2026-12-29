// The TONE3000 host half: Node fetch, the local OAuth callback server, PKCE values and the browser opener.
// The request shaping and validation stay in the domain tone3000 modules.

import { createHash, randomBytes } from "node:crypto";
import http from "node:http";

import {
  ToneError,
  authorizeUrl,
  callbackResult,
  createToneClient,
  exchangeToneCode,
  type CallbackOutcome,
  type ToneBrowserOpener,
  type ToneClient,
  type ToneFetch,
  type ToneSelection,
} from "../../domain/backend/tone3000";

export interface ToneHostClientOptions {
  fetch?: ToneFetch;
}

/** Implements the `nodeFetch` helper in the tone host client module. */
function nodeFetch(fetchImpl: typeof fetch): ToneFetch {
  return async (url, init) => {
    const response = await fetchImpl(url, {
      method: init?.method,
      headers: init?.headers,
      body: init?.body,
      redirect: init?.redirect,
      signal: init?.signal,
    });
    return {
      status: response.status,
      headers: {
        /** Returns a response header value. */
        get: (name) => response.headers.get(name),
      },
      /** Implements the `arrayBuffer` helper in the tone host client module. */
      arrayBuffer: () => response.arrayBuffer(),
    };
  };
}

/** Creates the node tone fetch. */
export function createNodeToneFetch(fetchImpl: typeof fetch = fetch): ToneFetch {
  return nodeFetch(fetchImpl);
}

/** Closes the quietly. */
function closeQuietly(server: http.Server): void {
  if (!server.listening) return;
  try {
    server.close();
  } catch {
    // Another callback already closed it.
  }
}

/** Implements the `listenCallback` helper in the tone host client module. */
function listenCallback(): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      const address = server.address();
      if (address === null || typeof address === "string") {
        closeQuietly(server);
        reject(new Error("Could not start the TONE3000 callback listener."));
        return;
      }
      resolve({ server, port: address.port });
    });
  });
}

/** Implements the `reply` helper in the tone host client module. */
function reply(response: http.ServerResponse, status: number, text: string): void {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  response.end(text);
}

/** Implements the `answerCallback` helper in the tone host client module. */
function answerCallback(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  port: number,
  state: string,
): { done: boolean; result: CallbackOutcome["result"] } {
  const hostOk = request.headers.host === `127.0.0.1:${port}`;
  const outcome: CallbackOutcome = hostOk
    ? callbackResult(request.url ?? "", state)
    : { accepted: false, result: null };
  if (!outcome.accepted) {
    reply(response, 400, "Invalid or expired HX Edit Unbound request.");
    return { done: false, result: null };
  }
  reply(response, 200, "Loading the selected tone in HX Edit Unbound...");
  return { done: true, result: outcome.result };
}

/** Waits the for callback. */
function waitForCallback(
  server: http.Server,
  port: number,
  state: string,
  signal: AbortSignal,
): Promise<CallbackOutcome["result"] | null> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    let settled = false;
    /** Implements the `finish` helper in the tone host client module. */
    const finish = (result: CallbackOutcome["result"] | null): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      closeQuietly(server);
      resolve(result);
    };
    /** Implements the `abort` helper in the tone host client module. */
    const abort = (): void => finish(null);
    signal.addEventListener("abort", abort, { once: true });
    server.on("request", (request, response) => {
      const answer = answerCallback(request, response, port, state);
      if (answer.done) finish(answer.result);
    });
    server.on("error", (error: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      reject(error);
    });
  });
}

/** Implements the `exchangeSelection` helper in the tone host client module. */
async function exchangeSelection(
  fetchImpl: ToneFetch,
  clientId: string,
  verifier: string,
  redirectUri: string,
  result: CallbackOutcome["result"],
): Promise<ToneSelection | null> {
  if (result === null) return null;
  if (result instanceof ToneError) throw result;
  const token = await exchangeToneCode(fetchImpl, {
    code: result.code,
    verifier,
    redirectUri,
    clientId,
  });
  return { toneId: result.toneId, token };
}

/** Opens the catalog. */
async function openCatalog(url: string, openBrowser: ToneBrowserOpener, signal: AbortSignal): Promise<boolean> {
  const opened = await Promise.resolve(openBrowser(url)).catch(() => false);
  if (opened) return true;
  if (signal.aborted) return false;
  throw new ToneError("Could not open the TONE3000 catalog in your browser.");
}

/** Selects the tone. */
async function selectTone(
  fetchImpl: ToneFetch,
  clientId: string,
  signal: AbortSignal,
  openBrowser: ToneBrowserOpener,
): Promise<ToneSelection | null> {
  if (signal.aborted) return null;
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(32).toString("base64url");
  const { server, port } = await listenCallback();
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const callbackAbort = new AbortController();
  /** Implements the `relay` helper in the tone host client module. */
  const relay = (): void => callbackAbort.abort();
  if (signal.aborted) callbackAbort.abort();
  else signal.addEventListener("abort", relay, { once: true });
  try {
    const url = authorizeUrl({ clientId, redirectUri, challenge, state });
    const callback = waitForCallback(server, port, state, callbackAbort.signal);
    if (!(await openCatalog(url, openBrowser, callbackAbort.signal))) {
      callbackAbort.abort();
      await callback;
      return null;
    }
    const result = await callback;
    return await exchangeSelection(fetchImpl, clientId, verifier, redirectUri, result);
  } finally {
    signal.removeEventListener("abort", relay);
    callbackAbort.abort();
    closeQuietly(server);
  }
}

/** Creates the tone host client. */
export function createToneHostClient(options: ToneHostClientOptions = {}): ToneClient {
  const fetchImpl = options.fetch ?? createNodeToneFetch();
  return createToneClient({
    fetch: fetchImpl,
    /** Implements the `select` operation. */
    select: (clientId, signal, openBrowser) => selectTone(fetchImpl, clientId, signal, openBrowser),
  });
}
