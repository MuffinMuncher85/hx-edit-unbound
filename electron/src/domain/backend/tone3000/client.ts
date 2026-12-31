// The TONE3000 network/OAuth boundary and its injectable HTTP implementation. The host owns
// the OAuth callback server, PKCE randomness and the browser opener; the domain owns request
// shaping, validation and response mapping.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { API } from "./constants";
import { readToneUrl, type ToneFetch } from "./download";
import { ToneError } from "./errors";
import { validateToneForImport } from "./models";
import { modelsQuery, tokenFormBody, toneApiUrl } from "./urls";

export type ToneBrowserOpener = (url: string) => boolean | Promise<boolean>;

export interface ToneSelection {
  toneId: number;
  token: string;
}

export interface ToneLookup {
  tone: UnknownRecord;
  models: unknown[];
}

export interface ToneClient {
  select(clientId: string, signal: AbortSignal, openBrowser: ToneBrowserOpener): Promise<ToneSelection | null>;
  getTone(toneId: number, token: string): Promise<ToneLookup>;
  download(url: string, token: string): Promise<Uint8Array>;
}

export interface ToneTokenExchange {
  code: string;
  verifier: string;
  redirectUri: string;
  clientId: string;
}

export interface HttpToneClientOptions {
  fetch: ToneFetch;
  select: ToneClient["select"];
}

/** Parses the JSON. */
function parseJson(data: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8").decode(data)) as unknown;
  } catch {
    throw new ToneError("TONE3000 returned an invalid response.");
  }
}

/** Reads the JSON. */
async function readJson(fetchImpl: ToneFetch, url: string, token: string): Promise<unknown> {
  return parseJson(await readToneUrl(fetchImpl, url, { token }));
}

/** Checks whether the value is a a2 entry. */
function isA2Entry(model: unknown): boolean {
  if (!isRecord(model)) return false;
  const version = model["architecture_version"];
  return version === 2 || version === "2";
}

/** Implements the `pageModels` helper in the client module. */
function pageModels(fetchImpl: ToneFetch, toneId: number, token: string, page: number): Promise<unknown> {
  return readJson(fetchImpl, `${API}/models?${modelsQuery(toneId, page)}`, token);
}

/** Implements the `modelPage` helper in the client module. */
function modelPage(batch: unknown): { models: unknown[]; totalPages: number } {
  if (!isRecord(batch) || !Array.isArray(batch["data"])) {
    throw new ToneError("TONE3000 returned an invalid model list.");
  }
  const total = batch["total_pages"];
  if (typeof total !== "number" || !Number.isFinite(total)) {
    throw new ToneError("TONE3000 returned an invalid model list.");
  }
  return { models: batch["data"].filter(isA2Entry), totalPages: total };
}

/** Implements the `fetchToneModels` helper in the client module. */
async function fetchToneModels(fetchImpl: ToneFetch, toneId: number, token: string): Promise<unknown[]> {
  const models: unknown[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const { models: batch, totalPages } = modelPage(await pageModels(fetchImpl, toneId, token, page));
    models.push(...batch);
    if (page >= totalPages) break;
  }
  return models;
}

/** tone3000.get_tone: the validated tone and every A2 model, following the page cap. */
export async function fetchTone(fetchImpl: ToneFetch, toneId: number, token: string): Promise<ToneLookup> {
  const tone = await readJson(fetchImpl, toneApiUrl(toneId), token);
  if (!isRecord(tone)) throw new ToneError("TONE3000 returned an invalid tone.");
  validateToneForImport(tone);
  const models = await fetchToneModels(fetchImpl, toneId, token);
  if (models.length === 0) throw new ToneError("This tone has no A2 profiles.");
  return { tone, models };
}

/** tone3000.select_tone's token exchange: the authorization code becomes a bearer token. */
export async function exchangeToneCode(fetchImpl: ToneFetch, request: ToneTokenExchange): Promise<string> {
  const form = tokenFormBody(request);
  const payload = parseJson(await readToneUrl(fetchImpl, `${API}/oauth/token`, { form }));
  const token = isRecord(payload) ? payload["access_token"] : undefined;
  if (typeof token !== "string" || !token) throw new ToneError("TONE3000 did not return an access token.");
  return token;
}

/** The HTTP-backed client: the host injects only the browser OAuth selection flow. */
export function createToneClient(options: HttpToneClientOptions): ToneClient {
  const { fetch: fetchImpl, select } = options;
  return {
    select,
    /** Returns the tone. */
    getTone: (toneId, token) => fetchTone(fetchImpl, toneId, token),
    /** Implements the `download` helper in the client module. */
    download: (url, token) => readToneUrl(fetchImpl, url, { token }),
  };
}
