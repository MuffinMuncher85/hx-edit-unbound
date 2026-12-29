import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  API,
  ORIGIN,
  ToneError,
  authorizeUrl,
  callbackResult,
  callbackTonePage,
  downloadHeaders,
  exceedsDownloadLimit,
  httpErrorForStatus,
  isModelDownloadUrl,
  isTone3000HttpsUrl,
  modelName,
  modelsQuery,
  prepareModelName,
  rememberToneLink,
  selectA2Model,
  readSelectionResult,
  redirectIsSecure,
  toneApiUrl,
  toneLinkForProfile,
  toneUrl,
  toneUrlFor,
  tokenFormBody,
  validPublishableKey,
  publishableKeyProblem,
  validateDownloadedNam,
  validateToneForImport,
  modelNumber,
  numberFromField,
  isA2Model,
  toneGearAllowed,
} from "../../src/domain/backend/tone3000";
import { ToneLinkStore } from "../../src/main/services/ToneLinkStore";

const TONE = { id: 42, name: "Tone name", gear: "amp-cab", url: "https://www.tone3000.com/tones/42" };
const MODEL = {
  id: 12345,
  name: "Plexi Clean",
  architecture_version: 2,
  model_url: "https://www.tone3000.com/api/v1/models/12345/download",
};
const NAM = Buffer.from(JSON.stringify({ architecture: "WaveNet", weights: [0.1], metadata: { gear_type: "amp" } }));

function callbackJson(value: Awaited<ReturnType<typeof callbackResult>>): unknown {
  if (!value.accepted) return { accepted: false, result: null };
  if (value.result === null) return { accepted: true, result: null };
  if (value.result instanceof ToneError) return { accepted: true, result: { error: value.result.message } };
  return { accepted: true, result: { code: value.result.code, toneId: value.result.toneId } };
}

describe("TONE3000 URLs and request shaping", () => {
  it("keeps only https TONE3000 tone pages and falls back to the tone address", () => {
    expect(toneUrl({ id: 42, url: "https://www.tone3000.com/tones/42" })).toBe("https://www.tone3000.com/tones/42");
    expect(toneUrl({ id: 42, url: "https://tone3000.com/tones/42" })).toBe("https://tone3000.com/tones/42");
    expect(toneUrl({ id: 42, url: "https://evil.example/tones/42" })).toBe(`${ORIGIN}/tones/42`);
    expect(toneUrl({ id: 42, url: "http://www.tone3000.com/tones/42" })).toBe(`${ORIGIN}/tones/42`);
    expect(toneUrl({ id: "42", url: "" })).toBe(`${ORIGIN}/tones/42`);
    expect(toneUrlFor({ name: "x" }, 42)).toBe(`${ORIGIN}/tones/42`);
    expect(isTone3000HttpsUrl("https://www.tone3000.com/tones/42")).toBe(true);
    expect(isTone3000HttpsUrl("https://tone3000.com.evil/tones/42")).toBe(false);
    expect(isTone3000HttpsUrl("http://www.tone3000.com/tones/42")).toBe(false);
    expect(callbackTonePage(42)).toBe(`${ORIGIN}/tones/42`);
  });

  it("validates API model URLs and request headers", () => {
    expect(isModelDownloadUrl("https://www.tone3000.com/api/v1/models/1/download")).toBe(true);
    expect(isModelDownloadUrl("https://www.tone3000.com/tones/1")).toBe(false);
    expect(isModelDownloadUrl("http://www.tone3000.com/api/v1/models/1/download")).toBe(false);
    expect(isModelDownloadUrl("https://www.tone3000.com.evil/api/v1/models/1/download")).toBe(false);
    expect(downloadHeaders(MODEL.model_url, "token")).toEqual({
      "User-Agent": "HX Edit NAM (TONE3000 Select)",
      Authorization: "Bearer token",
    });
    expect(downloadHeaders("https://evil.example/api/v1/model")).toEqual({
      "User-Agent": "HX Edit NAM (TONE3000 Select)",
    });
    expect(() => downloadHeaders("https://evil.example/api/v1/model", "token")).toThrow(
      "TONE3000 returned an unexpected model URL.",
    );
    expect(redirectIsSecure("https://www.tone3000.com")).toBe(true);
    expect(redirectIsSecure("http://www.tone3000.com")).toBe(false);
  });

  it("maps HTTP failures and the download limit to the Python messages", () => {
    expect(httpErrorForStatus(401).message).toBe("TONE3000 denied access. Reopen the catalog and sign in again.");
    expect(httpErrorForStatus(403).message).toBe("TONE3000 denied access. Reopen the catalog and sign in again.");
    expect(httpErrorForStatus(429).message).toBe("TONE3000 is rate limiting requests. Try again in a moment.");
    expect(httpErrorForStatus(500).message).toBe("TONE3000 returned HTTP 500.");
    expect(exceedsDownloadLimit(4 * 1024 * 1024)).toBe(false);
    expect(exceedsDownloadLimit(4 * 1024 * 1024 + 1)).toBe(true);
  });

  it("builds the authorize URL, token form and model query in the Python order", () => {
    expect(
      authorizeUrl({
        clientId: "t3k_pub_x",
        redirectUri: "http://127.0.0.1:1234/callback",
        challenge: "abc",
        state: "xyz",
      }),
    ).toBe(
      `${API}/oauth/authorize?client_id=t3k_pub_x&redirect_uri=http%3A%2F%2F127.0.0.1%3A1234%2Fcallback` +
        "&response_type=code&code_challenge=abc&code_challenge_method=S256&state=xyz&prompt=select_tone" +
        "&gears=amp_amp-cab_pedal&format=nam&architecture=2&menubar=true",
    );
    expect(
      tokenFormBody({
        code: "abc",
        verifier: "ver",
        redirectUri: "http://127.0.0.1:1234/callback",
        clientId: "t3k_pub_x",
      }).toString(),
    ).toBe(
      "grant_type=authorization_code&code=abc&code_verifier=ver" +
        "&redirect_uri=http%3A%2F%2F127.0.0.1%3A1234%2Fcallback&client_id=t3k_pub_x",
    );
    expect(modelsQuery(42, 1)).toBe("tone_id=42&architecture=2&page=1&page_size=100");
    expect(toneApiUrl(42)).toBe(`${API}/tones/42?architecture=2`);
  });
});

describe("TONE3000 OAuth callback", () => {
  it("accepts a valid code and tone ID", () => {
    expect(callbackResult("/callback?code=abc&state=xyz&tone_id=42", "xyz")).toEqual({
      accepted: true,
      result: { code: "abc", toneId: 42 },
    });
    expect(callbackResult("/callback?tone_id=42&state=xyz&code=a%2Fb", "xyz")).toEqual({
      accepted: true,
      result: { code: "a/b", toneId: 42 },
    });
  });

  it("rejects wrong paths, states, repeated fields and malformed IDs", () => {
    const invalid: Array<[string, string]> = [
      ["/other?state=xyz&code=a&tone_id=1", "xyz"],
      ["/callback?state=wrong&code=a&tone_id=1", "xyz"],
      ["/callback?code=a&tone_id=1", "xyz"],
      ["/callback?state=xyz&code=a&tone_id=0", "xyz"],
      ["/callback?state=xyz&code=a&tone_id=01", "xyz"],
      ["/callback?state=xyz&code=a&tone_id=abc", "xyz"],
      ["/callback?state=xyz&code=&tone_id=1", "xyz"],
      ["/callback?state=xyz&code=a&code=b&tone_id=1", "xyz"],
      ["/callback?state=xyz&state=xyz&code=a&tone_id=1", "xyz"],
      [`/callback?state=xyz&code=${"a".repeat(2049)}&tone_id=1`, "xyz"],
    ];
    for (const [path, state] of invalid) {
      expect(callbackResult(path, state)).toEqual({ accepted: false, result: null });
    }
    expect(callbackResult(`/callback?state=xyz&code=${"a".repeat(2048)}&tone_id=1`, "xyz")).toMatchObject({
      accepted: true,
      result: { toneId: 1 },
    });
  });

  it("handles cancel and error callbacks", () => {
    expect(callbackResult("/callback?state=xyz&canceled=true", "xyz")).toEqual({ accepted: true, result: null });
    expect(callbackResult("/callback?state=xyz&error=access_denied", "xyz")).toEqual({ accepted: true, result: null });
    const failed = callbackResult("/callback?state=xyz&error=server_error", "xyz");
    expect(failed).toMatchObject({ accepted: true });
    expect(failed.result).toBeInstanceOf(ToneError);
    expect((failed.result as ToneError).message).toBe("TONE3000 could not complete sign-in.");
  });
});

describe("TONE3000 model and key validation", () => {
  it("numbers and names models like tone_session", () => {
    expect(numberFromField(7)).toBe(7);
    expect(numberFromField(" 7 ")).toBe(7);
    for (const bad of [true, false, 0, -1, 7.5, "0", "x", "1a", "", null, undefined]) {
      expect(() => numberFromField(bad)).toThrow("TONE3000 returned an invalid profile ID.");
    }
    expect(modelNumber(MODEL)).toBe(12345);
    expect(() => modelNumber({})).toThrow("TONE3000 returned an invalid profile ID.");
    expect(() => modelNumber(null)).toThrow("TONE3000 returned an invalid profile.");
    expect(() => modelNumber({ id: true })).toThrow("TONE3000 returned an invalid profile ID.");
    expect(modelName({ id: 7, name: "" })).toBe("T3K 7");
    expect(modelName({ id: 7, name: "CON.txt" })).toBe("_CON.txt 7");
    expect(modelName({ id: 12345, name: "Plexi Clean" })).toBe("Plexi Clean 12345");
    expect(modelName({ id: 987654321, name: "A very long / name: with ünïcode <chars> and a lot more to cut" })).toBe(
      "A very long _ name_ w 987654321",
    );
    expect(prepareModelName({ id: 7, name: "Plexi" }, " PED")).toBe("Plexi PED 7");
    expect(prepareModelName({ id: 7, name: "" }, " L16")).toBe("T3K L16 7");
    expect(modelName({ id: 7, name: "Plexi" }, 7)).toBe("Plexi 7");
  });

  it("validates tones, A2 models and the selected profile", () => {
    expect(isA2Model({ architecture_version: 2 })).toBe(true);
    expect(isA2Model({ architecture_version: "2" })).toBe(true);
    expect(isA2Model({})).toBe(true);
    expect(isA2Model({ architecture_version: 3 })).toBe(false);
    expect(isA2Model(null)).toBe(false);
    expect(toneGearAllowed("amp")).toBe(true);
    expect(toneGearAllowed("cab")).toBe(false);
    expect(() => validateToneForImport({ format: "nam", gear: "amp" })).not.toThrow();
    expect(() => validateToneForImport({ format: "nam", gear: "cab" })).toThrow(
      "Choose a NAM amp, amp + cab or pedal tone.",
    );
    expect(() => validateToneForImport({ format: "hlx", gear: "amp" })).toThrow(
      "Choose a NAM amp, amp + cab or pedal tone.",
    );
    const selected = selectA2Model(
      TONE,
      [
        { ...MODEL, id: 1, name: "Old architecture", architecture_version: 3 },
        { ...MODEL, id: 2, name: "First A2", architecture_version: "2" },
        { ...MODEL, id: 3, name: "Second A2", architecture_version: 2 },
      ],
      42,
    );
    expect(selected).toMatchObject({
      number: 2,
      name: "First A2 2",
      url: MODEL.model_url,
      source: TONE.url,
      gear: "amp-cab",
      toneName: "Tone name",
    });
    expect(() => selectA2Model(TONE, [{ id: 1, architecture_version: 3 }], 42)).toThrow(
      "This tone has no compatible A2 NAM profiles.",
    );
    expect(() => selectA2Model(TONE, [{ id: 1, architecture_version: 2 }], 42)).toThrow(
      "TONE3000 did not return a downloadable A2 profile.",
    );
    expect(() => selectA2Model(TONE, [{ id: true, architecture_version: 2, model_url: "x" }], 42)).toThrow(
      "TONE3000 returned an invalid profile ID.",
    );
    expect(selectA2Model({ gear: "amp", name: "" }, [MODEL], 42).source).toBe(`${ORIGIN}/tones/42`);
    expect(readSelectionResult([42, "token"])).toEqual({ toneId: 42, token: "token" });
    expect(() => readSelectionResult([0, "token"])).toThrow("TONE3000 did not return a valid tone ID.");
    expect(() => readSelectionResult([42, ""])).toThrow("TONE3000 did not return an access token.");
    expect(() => readSelectionResult("bad")).toThrow("TONE3000 did not return a selected tone.");
  });

  it("validates downloaded NAM bytes", () => {
    expect(validateDownloadedNam(NAM)).toBe(NAM);
    expect(() => validateDownloadedNam("data")).toThrow("TONE3000 did not return a .nam file.");
    expect(() => validateDownloadedNam(Buffer.alloc(0))).toThrow("TONE3000 returned an empty .nam file.");
    expect(() => validateDownloadedNam(Buffer.from("not json"))).toThrow(
      "TONE3000 returned an unusable .nam file: not a NAM capture (not a .nam model file).",
    );
  });

  it("validates the Publishable Key and reports its problem", () => {
    expect(validPublishableKey("t3k_pub_test_key")).toBe(true);
    for (const bad of ["t3k_sec_something", "t3k_pub_", "t3k_pub_has space", "t3k_pub_bad\tkey", "t3k_pub_ünï", ""]) {
      expect(validPublishableKey(bad)).toBe(false);
    }
    expect(publishableKeyProblem("", "file.txt")).toBe("The TONE3000 Publishable Key in file.txt is empty.");
    expect(publishableKeyProblem("t3k_sec_x", "file.txt")).toBe(
      "The TONE3000 Publishable Key in file.txt is not valid. Use the Publishable Key (it starts with t3k_pub_), not a Secret Key.",
    );
    expect(publishableKeyProblem("t3k_pub_x", "file.txt")).toBeNull();
  });
});

describe("TONE3000 link memory", () => {
  it("reads links by the model ID at the end of a profile and rejects other hosts", () => {
    const links = { 12345: "https://www.tone3000.com/tones/42" };
    expect(toneLinkForProfile("Plexi Clean 12345", links)).toBe("https://www.tone3000.com/tones/42");
    expect(toneLinkForProfile("Plexi Clean", links)).toBeNull();
    expect(toneLinkForProfile(null, links)).toBeNull();
    expect(toneLinkForProfile("Plexi 12345", { 12345: "https://evil.example/tones/42" })).toBeNull();
    expect(rememberToneLink({}, 12345, "https://www.tone3000.com/tones/42")).toEqual({
      links: { 12345: "https://www.tone3000.com/tones/42" },
      changed: true,
    });
    expect(
      rememberToneLink({ 12345: "https://www.tone3000.com/tones/42" }, "12345", "https://www.tone3000.com/tones/42"),
    ).toMatchObject({ changed: false });
    expect(() => rememberToneLink({}, "not-a-number", "https://www.tone3000.com/tones/42")).toThrow();
  });
});

describe("ToneLinkStore persistence", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "hx-tone-links-test-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("remembers links, ignores malformed files and creates the folder", () => {
    const file = join(root, "HX Edit NAM", "tone-links.json");
    const store = new ToneLinkStore(file);
    expect(store.toneLink("Plexi 12345")).toBeNull();
    expect(store.remember(12345, "https://www.tone3000.com/tones/42")).toBe(true);
    expect(store.toneLink("Plexi 12345")).toBe("https://www.tone3000.com/tones/42");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ 12345: "https://www.tone3000.com/tones/42" });
    expect(store.remember(12345, "https://www.tone3000.com/tones/42")).toBe(true);
    expect(store.remember("not-a-number", "https://www.tone3000.com/tones/42")).toBe(false);
    writeFileSync(file, "{bad", "utf8");
    expect(store.toneLink("Plexi 12345")).toBeNull();
    expect(store.remember(1, "https://www.tone3000.com/tones/1")).toBe(false);
    writeFileSync(file, JSON.stringify({ 1: "https://evil.example/tones/1" }), "utf8");
    expect(store.toneLink("Plexi 1")).toBeNull();
  });
});

describe("Python parity for TONE3000 rules", () => {
  it("matches tone3000 and tone_session", () => {
    const python = resolve(".venv/bin/python");
    try {
      readFileSync(python);
    } catch {
      return;
    }
    const scratch = mkdtempSync(join(tmpdir(), "hx-tone-parity-"));
    try {
      const script = `
import json, sys
from urllib.parse import urlencode
sys.path.insert(0, 'lib/legacy/src')
import tone3000, tone_session
paths = [
  ('/callback?code=abc&state=xyz&tone_id=42', 'xyz'),
  ('/callback?state=xyz&code=abc&tone_id=0', 'xyz'),
  ('/callback?state=xyz&canceled=true', 'xyz'),
  ('/callback?state=xyz&error=access_denied', 'xyz'),
  ('/callback?state=xyz&error=x', 'xyz'),
  ('/callback?state=wrong&code=a&tone_id=1', 'xyz'),
  ('/callback?state=xyz&code=a&code=b&tone_id=1', 'xyz'),
  ('/callback?state=xyz&code=a&tone_id=1', 'xyz'),
  ('/other?state=xyz', 'xyz'),
]
callbacks = []
for path, state in paths:
    accepted, result = tone3000.callback_result(path, state)
    if not accepted:
        callbacks.append({'accepted': False, 'result': None})
    elif result is None:
        callbacks.append({'accepted': True, 'result': None})
    elif isinstance(result, tone3000.ToneError):
        callbacks.append({'accepted': True, 'result': {'error': str(result)}})
    else:
        callbacks.append({'accepted': True, 'result': {'code': result[0], 'toneId': result[1]}})
params = dict(client_id='t3k_pub_x', redirect_uri='http://127.0.0.1:1234/callback', response_type='code',
              code_challenge='abc', code_challenge_method='S256', state='xyz', prompt='select_tone',
              gears='amp_amp-cab_pedal', format='nam', architecture='2', menubar='true')
token = dict(grant_type='authorization_code', code='abc', code_verifier='ver',
             redirect_uri='http://127.0.0.1:1234/callback', client_id='t3k_pub_x')
models = urlencode(dict(tone_id=42, architecture=2, page=1, page_size=100))
print(json.dumps({
  'callbacks': callbacks,
  'authorize': f'{tone3000.API}/oauth/authorize?{urlencode(params)}',
  'token': urlencode(token),
  'models': models,
  'urls': [tone3000.tone_url({'id':42,'url':'https://www.tone3000.com/tones/42'}),
           tone3000.tone_url({'id':42,'url':'https://evil.example/tones/42'})],
  'names': [tone_session.model_name({'id':7,'name':''}), tone_session.model_name({'id':7,'name':'CON.txt'}),
            tone_session.model_name({'id':987654321,'name':'A very long / name: with ünïcode <chars> and a lot more to cut'})],
}))
`;
      const output = JSON.parse(
        execFileSync(python, ["-c", script], {
          cwd: resolve("."),
          encoding: "utf8",
          env: { ...process.env, LOCALAPPDATA: scratch },
        }),
      ) as {
        callbacks: unknown[];
        authorize: string;
        token: string;
        models: string;
        urls: string[];
        names: string[];
      };
      const paths: Array<[string, string]> = [
        ["/callback?code=abc&state=xyz&tone_id=42", "xyz"],
        ["/callback?state=xyz&code=abc&tone_id=0", "xyz"],
        ["/callback?state=xyz&canceled=true", "xyz"],
        ["/callback?state=xyz&error=access_denied", "xyz"],
        ["/callback?state=xyz&error=x", "xyz"],
        ["/callback?state=wrong&code=a&tone_id=1", "xyz"],
        ["/callback?state=xyz&code=a&code=b&tone_id=1", "xyz"],
        ["/callback?state=xyz&code=a&tone_id=1", "xyz"],
        ["/other?state=xyz", "xyz"],
      ];
      expect(paths.map(([path, state]) => callbackJson(callbackResult(path, state)))).toEqual(output.callbacks);
      expect(
        authorizeUrl({
          clientId: "t3k_pub_x",
          redirectUri: "http://127.0.0.1:1234/callback",
          challenge: "abc",
          state: "xyz",
        }),
      ).toBe(output.authorize);
      expect(
        tokenFormBody({
          code: "abc",
          verifier: "ver",
          redirectUri: "http://127.0.0.1:1234/callback",
          clientId: "t3k_pub_x",
        }).toString(),
      ).toBe(output.token);
      expect(modelsQuery(42, 1)).toBe(output.models);
      expect(toneUrl({ id: 42, url: "https://www.tone3000.com/tones/42" })).toBe(output.urls[0]);
      expect(toneUrl({ id: 42, url: "https://evil.example/tones/42" })).toBe(output.urls[1]);
      expect([
        modelName({ id: 7, name: "" }),
        modelName({ id: 7, name: "CON.txt" }),
        modelName({ id: 987654321, name: "A very long / name: with ünïcode <chars> and a lot more to cut" }),
      ]).toEqual(output.names);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
