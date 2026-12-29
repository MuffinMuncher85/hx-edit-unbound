import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DemoSessionService } from "../../src/domain/backend";
import type {
  ToneBrowserOpener,
  ToneClient,
  ToneFetch,
  ToneFetchInit,
  ToneFetchResponse,
} from "../../src/domain/backend/tone3000";
import { createDemoTonePort } from "../../src/main/services/DemoToneHost";
import { createToneHostClient } from "../../src/main/services/ToneHostClient";
import { namBytes, sessionCatalog } from "./fixtures/sessionCatalog";

const temporary: string[] = [];

afterEach(() => {
  for (const folder of temporary.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

function workspace(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "hx-tone-host-"));
  temporary.push(folder);
  return folder;
}

function jsonResponse(status: number, body: unknown): ToneFetchResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    headers: { get: () => null },
    arrayBuffer: async () => bytes,
  };
}

function callbackOpener(parameters: Record<string, string>): ToneBrowserOpener {
  return async (url) => {
    const authorize = new URL(url);
    const redirect = new URL(authorize.searchParams.get("redirect_uri") ?? "");
    for (const [name, value] of Object.entries(parameters)) {
      redirect.searchParams.set(name, value.replace("{state}", authorize.searchParams.get("state") ?? ""));
    }
    const response = await fetch(redirect);
    expect(response.status).toBe(200);
    return true;
  };
}

describe("the TONE3000 host client", () => {
  it("runs the OAuth callback, exchanges the code and returns the selection", async () => {
    const calls: { url: string; init?: ToneFetchInit }[] = [];
    const fetchImpl: ToneFetch = async (url, init) => {
      calls.push({ url, ...(init ? { init } : {}) });
      if (url.endsWith("/oauth/token")) return jsonResponse(200, { access_token: "token-1" });
      return jsonResponse(404, {});
    };
    const client = createToneHostClient({ fetch: fetchImpl });
    const selection = await client.select(
      "t3k_pub_key",
      new AbortController().signal,
      callbackOpener({ state: "{state}", code: "code-1", tone_id: "42" }),
    );
    expect(selection).toEqual({ toneId: 42, token: "token-1" });
    expect(calls[0]?.url).toContain("/oauth/token");
    expect(calls[0]?.init?.body).toContain("code=code-1");
    expect(calls[0]?.init?.body).toContain("code_verifier=");
  });

  it("returns no selection when the callback is cancelled or the signal is aborted", async () => {
    const client = createToneHostClient({ fetch: async () => jsonResponse(500, {}) });
    const cancelled = await client.select(
      "t3k_pub_key",
      new AbortController().signal,
      callbackOpener({ state: "{state}", canceled: "true" }),
    );
    expect(cancelled).toBeNull();
    const controller = new AbortController();
    const pending = client.select("t3k_pub_key", controller.signal, async () => true);
    controller.abort();
    await expect(pending).resolves.toBeNull();
  });

  it("raises the callback error and refuses to start without a browser", async () => {
    const client = createToneHostClient({ fetch: async () => jsonResponse(500, {}) });
    await expect(
      client.select(
        "t3k_pub_key",
        new AbortController().signal,
        callbackOpener({ state: "{state}", error: "access_denied" }),
      ),
    ).resolves.toBeNull();
    await expect(
      client.select(
        "t3k_pub_key",
        new AbortController().signal,
        callbackOpener({ state: "{state}", error: "server_error" }),
      ),
    ).rejects.toThrow("TONE3000 could not complete sign-in.");
    await expect(client.select("t3k_pub_key", new AbortController().signal, async () => false)).rejects.toThrow(
      "Could not open the TONE3000 catalog in your browser.",
    );
  });
});

function fakeToneClient(nam: Uint8Array): ToneClient {
  return {
    select: async () => ({ toneId: 7, token: "token" }),
    getTone: async () => ({
      tone: { id: 7, format: "nam", gear: "amp", name: "Tone Seven", url: "https://www.tone3000.com/tones/7" },
      models: [
        { id: 99, name: "Profile", architecture_version: 2, model_url: "https://www.tone3000.com/api/v1/model/99" },
      ],
    }),
    download: async () => nam,
  };
}

async function waitUntilDone(status: () => { done: boolean }): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (status().done) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("the TONE3000 selection did not finish: " + JSON.stringify(status()));
}

function toneStatus(port: { status: Record<string, unknown> }): {
  done: boolean;
  running: boolean;
  error: string;
  identity: string;
} {
  return port.status as { done: boolean; running: boolean; error: string; identity: string };
}

describe("the demo TONE3000 port", () => {
  it("mirrors a downloaded capture into the demo library and remembers its link", async () => {
    const folder = workspace();
    const keyFile = path.join(folder, "tone3000-publishable-key");
    fs.writeFileSync(keyFile, "t3k_pub_key");
    const session = new DemoSessionService(sessionCatalog());
    const nam = namBytes({ gear_type: "amp" });
    const port = createDemoTonePort(session, {
      keyStore: { keyFile: () => keyFile, readKey: () => "t3k_pub_key" },
      openBrowser: async () => true,
      client: fakeToneClient(nam),
      namConverter: { available: () => true, convert: () => new Uint8Array([1, 2]) },
    });
    expect(toneStatus(port).running).toBe(false);
    port.choose();
    await waitUntilDone(() => toneStatus(port));
    expect(toneStatus(port).error).toBe("");
    const identity = toneStatus(port).identity;
    expect(identity).toMatch(/^[0-9a-f]{64}$/);
    expect(session.namBytes[identity]).toEqual(nam);
    expect(session.libraryEntries[identity]?.name).toBe("Profile 99");
    expect(session.libraryEntries[identity]?.gear).toBe("amp");
    const links = JSON.parse(fs.readFileSync(path.join(folder, "tone-links.json"), "utf8")) as Record<string, string>;
    expect(links["99"]).toBe("https://www.tone3000.com/tones/7");
  });

  it("reports a missing Publishable Key without starting a selection", async () => {
    const session = new DemoSessionService(sessionCatalog());
    const port = createDemoTonePort(session, {
      keyStore: { keyFile: () => path.join(workspace(), "key"), readKey: () => "" },
      openBrowser: async () => true,
      client: fakeToneClient(namBytes()),
    });
    const messages = await port.choose();
    expect(toneStatus(port).running).toBe(false);
    expect(toneStatus(port).error).toContain("Publishable Key");
    expect(messages.some((message) => message.type === "notice")).toBe(true);
  });
});
