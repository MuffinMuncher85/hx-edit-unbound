// TONE3000 authenticated downloads from tone3000.py. Network access is injected as a
// fetch-like function so this domain module never imports Node's fetch or http.

import { DOWNLOAD_LIMIT, INSECURE_REDIRECT, MAX_MODEL_BYTES } from "./constants";
import { ToneError } from "./errors";
import { downloadHeaders, httpErrorForStatus, networkErrorMessage, redirectIsSecure } from "./urls";

export interface ToneFetchHeaders {
  get(name: string): string | null;
}

export interface ToneFetchResponse {
  status: number;
  headers: ToneFetchHeaders;
  arrayBuffer(): Promise<ArrayBuffer | Uint8Array>;
}

export interface ToneFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  redirect?: "manual" | "follow" | "error";
  signal?: AbortSignal;
}

export type ToneFetch = (url: string, init?: ToneFetchInit) => Promise<ToneFetchResponse>;

export type ToneForm = URLSearchParams | Record<string, string>;

export interface ReadToneUrlOptions {
  token?: string | null;
  form?: ToneForm;
  limit?: number;
  signal?: AbortSignal;
}

interface RequestState {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

const MAX_REDIRECTS = 10;

/** Implements the `formBody` helper in the download module. */
function formBody(form: ToneForm): string {
  return form instanceof URLSearchParams ? form.toString() : new URLSearchParams(form).toString();
}

/** Creates a copy without authorization. */
function withoutAuthorization(headers: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== "authorization") next[name] = value;
  }
  return next;
}

/** Implements the `redirectStatus` helper in the download module. */
function redirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/** Requires the success. */
function requireSuccess(status: number): void {
  if (status < 200 || status >= 300) throw httpErrorForStatus(status);
}

/** Resolves the location. */
function resolveLocation(location: string, base: string): string {
  try {
    return new URL(location, base).toString();
  } catch {
    throw new ToneError("TONE3000 returned an invalid redirect.");
  }
}

/** Implements the `redirectRequest` helper in the download module. */
function redirectRequest(state: RequestState, status: number, location: string | null): RequestState {
  if (!location) throw httpErrorForStatus(status);
  const url = resolveLocation(location, state.url);
  if (!redirectIsSecure(url)) throw new ToneError(INSECURE_REDIRECT);
  const dropBody = state.method === "POST" && (status === 301 || status === 302 || status === 303);
  return {
    url,
    method: status === 303 || dropBody ? "GET" : state.method,
    headers: withoutAuthorization(state.headers),
    body: status === 303 || dropBody ? undefined : state.body,
  };
}

/** Implements the `send` operation. */
async function send(fetchImpl: ToneFetch, state: RequestState, signal?: AbortSignal): Promise<ToneFetchResponse> {
  try {
    return await fetchImpl(state.url, {
      method: state.method,
      headers: state.headers,
      body: state.body,
      redirect: "manual",
      signal,
    });
  } catch (error) {
    if (error instanceof ToneError) throw error;
    throw new ToneError(networkErrorMessage());
  }
}

/** Reads the bytes. */
async function readBytes(response: ToneFetchResponse): Promise<Uint8Array> {
  try {
    const raw = await response.arrayBuffer();
    return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  } catch {
    throw new ToneError(networkErrorMessage());
  }
}

/** Reads the final. */
async function readFinal(response: ToneFetchResponse, limit: number): Promise<Uint8Array> {
  requireSuccess(response.status);
  const data = await readBytes(response);
  if (data.length > limit) throw new ToneError(DOWNLOAD_LIMIT);
  return data;
}

/**
 * tone3000.read_url: read a TONE3000 API URL with its User-Agent, optional bearer token
 * (only for TONE3000 API URLs), optional form POST, https-only redirects, and a size limit.
 */
export async function readToneUrl(
  fetchImpl: ToneFetch,
  url: string,
  options: ReadToneUrlOptions = {},
): Promise<Uint8Array> {
  const limit = options.limit ?? MAX_MODEL_BYTES;
  const body = options.form ? formBody(options.form) : undefined;
  let state: RequestState = {
    url,
    method: body === undefined ? "GET" : "POST",
    headers: { ...downloadHeaders(url, options.token) },
    body,
  };
  if (body !== undefined) state.headers["Content-Type"] = "application/x-www-form-urlencoded";
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const response = await send(fetchImpl, state, options.signal);
    if (!redirectStatus(response.status)) return await readFinal(response, limit);
    if (redirects === MAX_REDIRECTS) break;
    state = redirectRequest(state, response.status, response.headers.get("location"));
  }
  throw new ToneError("TONE3000 redirected too many times.");
}
