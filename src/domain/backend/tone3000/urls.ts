// TONE3000 link, callback and request shaping from tone3000.py. Network calls stay with the host.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import {
  API,
  API_HOSTS,
  CALLBACK_ERROR,
  CALLBACK_PATH,
  MAX_MODEL_BYTES,
  ORIGIN,
  UNEXPECTED_MODEL_URL,
  USER_AGENT,
} from "./constants";
import { ToneError } from "./errors";

export interface UrlParts {
  scheme: string;
  netloc: string;
  path: string;
  query: string;
  fragment: string;
}

/** A url split close to Python's urlsplit: authority, path, query and fragment kept verbatim. */
export function splitUrl(raw: string): UrlParts {
  let rest = String(raw ?? "");
  let fragment = "";
  const hash = rest.indexOf("#");
  if (hash >= 0) {
    fragment = rest.slice(hash + 1);
    rest = rest.slice(0, hash);
  }
  let query = "";
  const question = rest.indexOf("?");
  if (question >= 0) {
    query = rest.slice(question + 1);
    rest = rest.slice(0, question);
  }
  let scheme = "";
  const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(rest);
  if (schemeMatch) {
    scheme = (schemeMatch[1] ?? "").toLowerCase();
    rest = rest.slice(schemeMatch[0].length);
  }
  let netloc = "";
  if (rest.startsWith("//")) {
    const authority = rest.slice(2);
    const slash = authority.indexOf("/");
    if (slash >= 0) {
      netloc = authority.slice(0, slash);
      rest = authority.slice(slash);
    } else {
      netloc = authority;
      rest = "";
    }
  }
  return { scheme, netloc, path: rest, query, fragment };
}

/** Parse a query string like urllib.parse.parse_qs(..., keep_blank_values=True). */
export function parseQuery(query: string): Map<string, string[]> {
  const parsed = new Map<string, string[]>();
  for (const [key, value] of new URLSearchParams(query)) {
    const values = parsed.get(key);
    if (values) values.push(value);
    else parsed.set(key, [value]);
  }
  return parsed;
}

/** Python int() coercion for IDs: booleans, whole numbers and decimal strings. */
export function integerValue(value: unknown): number {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string") {
    const text = value.trim();
    if (/^[+-]?\d+$/.test(text)) return Number(text);
  }
  throw new Error("invalid integer");
}

/** Checks whether the value is a TONE3000 https URL. */
export function isTone3000HttpsUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const parts = splitUrl(url);
  return parts.scheme === "https" && API_HOSTS.has(parts.netloc);
}

/** tone3000.tone_url: the tone's https TONE3000 page, or its standard address. */
export function toneUrl(tone: UnknownRecord): string {
  const candidate = typeof tone["url"] === "string" ? tone["url"] : "";
  if (isTone3000HttpsUrl(candidate)) return candidate;
  return `${ORIGIN}/tones/${integerValue(tone["id"])}`;
}

/** tone_session._tone_url: the tone URL with the selected tone ID as fallback. */
export function toneUrlFor(tone: UnknownRecord, toneId: number): string {
  try {
    return toneUrl(tone);
  } catch {
    return `${ORIGIN}/tones/${toneId}`;
  }
}

/** tone3000.read_url's token check: only the TONE3000 API may receive a bearer token. */
export function isModelDownloadUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const parts = splitUrl(url);
  return parts.scheme === "https" && API_HOSTS.has(parts.netloc) && parts.path.startsWith("/api/v1/");
}

/** Implements the `downloadHeaders` helper in the urls module. */
export function downloadHeaders(url: string, token?: string | null): Record<string, string> {
  const headers: Record<string, string> = { "User-Agent": USER_AGENT };
  if (token) {
    if (!isModelDownloadUrl(url)) throw new ToneError(UNEXPECTED_MODEL_URL);
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

/** tone3000.NoAuthRedirect: an insecure redirect is refused. */
export function redirectIsSecure(url: string): boolean {
  return splitUrl(url).scheme === "https";
}

/** tone3000.read_url's HTTP status messages. */
export function httpErrorForStatus(status: number): ToneError {
  if (status === 401 || status === 403) {
    return new ToneError("TONE3000 denied access. Reopen the catalog and sign in again.");
  }
  if (status === 429) return new ToneError("TONE3000 is rate limiting requests. Try again in a moment.");
  return new ToneError(`TONE3000 returned HTTP ${status}.`);
}

/** Returns the network error message. */
export function networkErrorMessage(): string {
  return "Could not reach TONE3000. Check your connection and try again.";
}

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
}

/** tone3000.select_tone's authorize URL. */
export function authorizeUrl(request: AuthorizeRequest): string {
  const params = new URLSearchParams();
  params.set("client_id", request.clientId);
  params.set("redirect_uri", request.redirectUri);
  params.set("response_type", "code");
  params.set("code_challenge", request.challenge);
  params.set("code_challenge_method", "S256");
  params.set("state", request.state);
  params.set("prompt", "select_tone");
  params.set("gears", "amp_amp-cab_pedal");
  params.set("format", "nam");
  params.set("architecture", "2");
  params.set("menubar", "true");
  return `${API}/oauth/authorize?${params.toString()}`;
}

/** The form body tone3000.select_tone sends to /oauth/token. */
export function tokenFormBody(request: {
  code: string;
  verifier: string;
  redirectUri: string;
  clientId: string;
}): URLSearchParams {
  const form = new URLSearchParams();
  form.set("grant_type", "authorization_code");
  form.set("code", request.code);
  form.set("code_verifier", request.verifier);
  form.set("redirect_uri", request.redirectUri);
  form.set("client_id", request.clientId);
  return form;
}

/** Implements the `toneApiUrl` helper in the urls module. */
export function toneApiUrl(toneId: number): string {
  return `${API}/tones/${toneId}?architecture=2`;
}

/** Implements the `modelsQuery` helper in the urls module. */
export function modelsQuery(toneId: number, page: number, pageSize = 100): string {
  const query = new URLSearchParams();
  query.set("tone_id", String(toneId));
  query.set("architecture", "2");
  query.set("page", String(page));
  query.set("page_size", String(pageSize));
  return query.toString();
}

export type CallbackOutcome =
  { accepted: false; result: null } | { accepted: true; result: null | ToneError | { code: string; toneId: number } };

const INVALID_CALLBACK: CallbackOutcome = { accepted: false, result: null };

/** tone3000.callback_result: validate the OAuth redirect's path, state and query. */
export function callbackResult(path: string, state: string): CallbackOutcome {
  const parts = splitUrl(path);
  if (parts.path !== CALLBACK_PATH) return INVALID_CALLBACK;
  const query = parseQuery(parts.query);
  const states = query.get("state") ?? [""];
  if ((states[0] ?? "") !== state) return INVALID_CALLBACK;
  for (const values of query.values()) if (values.length !== 1) return INVALID_CALLBACK;
  if (query.get("canceled")?.[0] === "true" || query.get("error")?.[0] === "access_denied") {
    return { accepted: true, result: null };
  }
  if (query.has("error")) return { accepted: true, result: new ToneError(CALLBACK_ERROR) };
  const code = query.get("code")?.[0] ?? "";
  const toneId = query.get("tone_id")?.[0] ?? "";
  if (!code || code.length > 2048 || !/^[1-9][0-9]{0,17}$/.test(toneId)) return INVALID_CALLBACK;
  return { accepted: true, result: { code, toneId: Number(toneId) } };
}

/** tone_session's model-download byte limit. */
export function exceedsDownloadLimit(bytes: number): boolean {
  return bytes > MAX_MODEL_BYTES;
}

/** Implements the `callbackTonePage` helper in the urls module. */
export function callbackTonePage(toneId: number): string {
  return `${ORIGIN}/tones/${toneId}`;
}

/** The tone-links record type: model ID string -> tone page URL. */
export type ToneLinks = UnknownRecord;

/** Implements the `linksRecord` helper in the urls module. */
export function linksRecord(value: unknown): UnknownRecord {
  return isRecord(value) ? value : {};
}
