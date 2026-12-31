import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { inspectPayload } from "../../src/domain/backend/live/floorInventory";
import { wavFromSamples } from "../../src/domain/backend/ir";
import type { NamConverterPort } from "../../src/domain/backend/session/types";
import {
  type ToneBrowserOpener,
  type ToneClient,
  type ToneFetch,
  type ToneFetchResponse,
} from "../../src/domain/backend/tone3000";
import { LibraryRepository } from "../../src/main/services/LibraryRepository";
import { createLiveToneHost, type LiveToneHost } from "../../src/main/services/LiveToneHost";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { namBytes } from "./fixtures/sessionCatalog";

const KEY = "t3k_pub_live_key";

interface SetupOptions {
  key?: string;
  client?: ToneClient;
  converter?: NamConverterPort;
  openBrowser?: ToneBrowserOpener;
  fetch?: ToneFetch;
}

interface Setup {
  root: string;
  folder: string;
  keyFile: string;
  repository: LibraryRepository;
  host: LiveToneHost;
}

let current: Setup | null = null;

beforeEach(() => {
  current = null;
});

afterEach(async () => {
  if (current) await current.host.close();
  if (current) rmSync(current.root, { recursive: true, force: true });
});

function fakeClient(nam: Uint8Array, select?: ToneClient["select"]): ToneClient {
  return {
    select: select ?? (async () => ({ toneId: 7, token: "token" })),
    getTone: async () => ({
      tone: { id: 7, format: "nam", gear: "amp", name: "Tone Seven", url: "https://www.tone3000.com/tones/7" },
      models: [
        { id: 99, name: "Profile", architecture_version: 2, model_url: "https://www.tone3000.com/api/v1/model/99" },
      ],
    }),
    download: async () => nam,
  };
}

function setup(options: SetupOptions = {}): Setup {
  const root = mkdtempSync(join(tmpdir(), "hx-live-tone-"));
  const folder = join(root, "NAM Library");
  const keyFile = join(root, "tone3000-publishable-key");
  if (options.key !== "") writeFileSync(keyFile, options.key ?? KEY);
  const repository = new LibraryRepository(folder, { now: () => new Date(2026, 0, 2, 12, 0, 0) });
  const nam = namBytes({ gear_type: "amp" });
  const host = createLiveToneHost(repository, {
    keyStore: { keyFile: () => keyFile, readKey: () => (options.key === "" ? "" : readFileSync(keyFile, "utf8")) },
    openBrowser: options.openBrowser ?? (async () => true),
    ...(options.client ? { client: options.client } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(!options.client && !options.fetch ? { client: fakeClient(nam) } : {}),
    ...(options.converter ? { converter: options.converter } : {}),
  });
  current = { root, folder, keyFile, repository, host };
  return current;
}

function statusOf(host: LiveToneHost): {
  done: boolean;
  running: boolean;
  error: string;
  text: string;
  cancelled: boolean;
  identity: string;
} {
  return host.port.status as {
    done: boolean;
    running: boolean;
    error: string;
    text: string;
    cancelled: boolean;
    identity: string;
  };
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("the TONE3000 selection did not finish");
}

const noticeText = (messages: ServerMessage[]): string =>
  messages
    .filter((message) => message.type === "notice")
    .map((message) => message.text)
    .join(" ");

function jsonResponse(status: number, body: unknown): ToneFetchResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return { status, headers: { get: () => null }, arrayBuffer: async () => bytes };
}

function bytesResponse(bytes: Uint8Array): ToneFetchResponse {
  return { status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes };
}

describe("the live TONE3000 host", () => {
  it("mirrors a selected capture into the persistent library and remembers its link", async () => {
    const nam = namBytes({ gear_type: "amp" });
    const wav = wavFromSamples([0.1, 0.2]);
    const chosen = setup({
      client: fakeClient(nam),
      converter: { available: () => true, convert: () => wav },
    });

    const messages = await chosen.host.port.choose();
    expect(messages.some((message) => message.type === "tone")).toBe(true);
    await waitUntil(() => statusOf(chosen.host).done);
    expect(statusOf(chosen.host).error).toBe("");
    const identity = statusOf(chosen.host).identity;
    expect(identity).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(join(chosen.folder, `${identity}.nam`))).toBe(true);
    expect(chosen.repository.entries()[identity]).toMatchObject({
      name: "Profile 99",
      gear: "amp",
      source: "https://www.tone3000.com/tones/7",
    });
    expect(
      chosen.repository.setSlotInventory({
        epoch: 1,
        state: "verified",
        entries: [[4, inspectPayload(wav).contentId]],
        remembered: [],
      }),
    ).toBe(true);
    expect(chosen.repository.entries()[identity]?.irSlots).toEqual([4]);
    const links = JSON.parse(readFileSync(join(chosen.root, "tone-links.json"), "utf8")) as Record<string, string>;
    expect(links["99"]).toBe("https://www.tone3000.com/tones/7");
  });

  it("reports a missing key with the standard notice and status", async () => {
    const chosen = setup({ key: "" });
    const messages = await chosen.host.port.choose();
    expect(noticeText(messages)).toContain("Publishable Key");
    expect(messages.some((message) => message.type === "tone")).toBe(true);
    expect(statusOf(chosen.host).running).toBe(false);
    expect(statusOf(chosen.host).error).toContain("Publishable Key");
  });

  it("runs the OAuth selection through the live host with the authorize URL as the browser target", async () => {
    const nam = namBytes({ gear_type: "amp" });
    const opened: string[] = [];
    const fetchImpl: ToneFetch = async (url) => {
      if (url.endsWith("/oauth/token")) return jsonResponse(200, { access_token: "token-1" });
      if (url.includes("/tones/7?")) {
        return jsonResponse(200, {
          id: 7,
          format: "nam",
          gear: "amp",
          name: "Tone Seven",
          url: "https://www.tone3000.com/tones/7",
        });
      }
      if (url.includes("/models?")) {
        return jsonResponse(200, {
          data: [
            {
              id: 99,
              name: "Profile",
              architecture_version: 2,
              model_url: "https://www.tone3000.com/api/v1/models/99/download",
            },
          ],
          total_pages: 1,
        });
      }
      if (url.includes("/models/99/download")) return bytesResponse(nam);
      return jsonResponse(404, {});
    };
    const chosen = setup({
      fetch: fetchImpl,
      converter: { available: () => true, convert: () => wavFromSamples([0.1]) },
      openBrowser: async (url) => {
        opened.push(url);
        const authorize = new URL(url);
        const redirect = new URL(authorize.searchParams.get("redirect_uri") ?? "");
        redirect.searchParams.set("state", authorize.searchParams.get("state") ?? "");
        redirect.searchParams.set("code", "code-1");
        redirect.searchParams.set("tone_id", "7");
        const response = await fetch(redirect);
        expect(response.status).toBe(200);
        return true;
      },
    });
    chosen.host.port.choose();
    await waitUntil(() => statusOf(chosen.host).done);
    expect(statusOf(chosen.host).error).toBe("");
    expect(new URL(opened[0]!).pathname).toBe("/api/v1/oauth/authorize");
    expect(statusOf(chosen.host).identity).toMatch(/^[0-9a-f]{64}$/);
    expect(chosen.repository.entries()[statusOf(chosen.host).identity]?.name).toBe("Profile 99");
  });

  it("cancels a wait and returns the cancelled status", async () => {
    const select: ToneClient["select"] = (_clientId, signal) =>
      new Promise((resolve) => {
        if (signal.aborted) resolve(null);
        else signal.addEventListener("abort", () => resolve(null), { once: true });
      });
    const chosen = setup({ client: fakeClient(namBytes(), select) });
    await chosen.host.port.choose();
    await waitUntil(() => statusOf(chosen.host).running);
    const messages = await chosen.host.port.cancel();
    expect(messages.some((message) => message.type === "tone")).toBe(true);
    await waitUntil(() => statusOf(chosen.host).done);
    expect(statusOf(chosen.host)).toMatchObject({ cancelled: true, text: "Cancelled.", error: "" });
    expect(chosen.host.port.status).toEqual(statusOf(chosen.host));
  });

  it("rolls a new capture back when the conversion fails", async () => {
    const chosen = setup({
      converter: {
        available: () => true,
        convert: async () => {
          throw new Error("nam2ir failed");
        },
      },
    });
    await chosen.host.port.choose();
    await waitUntil(() => statusOf(chosen.host).done);
    expect(statusOf(chosen.host).error).toBe("nam2ir failed");
    expect(statusOf(chosen.host).identity).toBe("");
    expect(chosen.repository.entries()).toEqual({});
    expect(existsSync(join(chosen.root, "tone-links.json"))).toBe(false);
  });

  it("keeps a capture without a converter as a failure with rollback", async () => {
    const chosen = setup({ converter: { available: () => false, convert: () => wavFromSamples([0.1]) } });
    await chosen.host.port.choose();
    await waitUntil(() => statusOf(chosen.host).done);
    expect(statusOf(chosen.host).error).toContain("NAM converter is not available");
    expect(chosen.repository.entries()).toEqual({});
  });

  it("notifies a settled selection so the live tray can preview the kept capture", async () => {
    const chosen = setup({ converter: { available: () => true, convert: () => wavFromSamples([0.1]) } });
    const seen: Record<string, unknown>[] = [];
    chosen.host.port.subscribe?.((status) => seen.push(status));
    await chosen.host.port.choose();
    await waitUntil(() => seen.length > 0);
    expect(seen[0]).toMatchObject({
      done: true,
      error: "",
      identity: statusOf(chosen.host).identity,
    });
  });
});
