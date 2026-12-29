import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { APP_ORIGIN, createAppProtocol } from "../../src/main/services/AppProtocolService";
import { DemoApiService } from "../../src/main/services/DemoApiService";
import { createNativeContainerAdapter } from "../../src/main/services/NativeContainerAdapter";
import { DemoSessionService } from "../../src/domain/backend";
import { wavFromSamples } from "../../src/domain/backend/ir";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { namBytes, sessionCatalog } from "./fixtures/sessionCatalog";

const ROOT = path.resolve(__dirname, "..", "..");
const temporary: string[] = [];

afterEach(() => {
  for (const folder of temporary.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

function workspace(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "hx-demo-api-"));
  temporary.push(folder);
  return folder;
}

function api(): DemoApiService {
  const session = new DemoSessionService(sessionCatalog(), { nativeContainer: createNativeContainerAdapter() });
  const assets = workspace();
  fs.mkdirSync(path.join(assets, "models"), { recursive: true });
  fs.writeFileSync(path.join(assets, "models", "a.png"), Buffer.from([1, 2, 3]));
  fs.writeFileSync(path.join(assets, "secret.png"), Buffer.from([9]));
  return new DemoApiService({ session, folders: { models: path.join(assets, "models") } });
}

function request(route: string, init?: RequestInit): Request {
  return new Request(`http://127.0.0.1${route}`, init);
}

function postJson(route: string, body: unknown): Request {
  return request(route, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

function types(messages: unknown): string[] {
  return Array.isArray(messages) ? (messages as ServerMessage[]).map((message) => message.type) : [];
}

function noticeText(messages: unknown): string {
  const notice = Array.isArray(messages)
    ? (messages as ServerMessage[]).find((message) => message.type === "notice")
    : undefined;
  return notice?.type === "notice" ? notice.text : "";
}

describe("the TypeScript demo API", () => {
  it("serves boot, config, live and preset routes without Python", async () => {
    const service = api();
    const boot = await service.handle(request("/api/boot"));
    expect(boot.status).toBe(200);
    expect(types(await boot.json())).toEqual([
      "catalog",
      "dspCosts",
      "state",
      "dsp",
      "look",
      "library",
      "options",
      "shown",
    ]);
    expect(await (await service.handle(request("/api/config"))).json()).toEqual({ demo: true, live: false });
    expect(await (await service.handle(request("/api/live"))).json()).toEqual({
      live: false,
      error: "the TypeScript demo session has no Helix connection",
    });
    const preset = await service.handle(request("/api/preset"));
    expect(await preset.json()).toMatchObject({ format: "hx-edit-unbound-demo", version: 1 });
    const attachment = await service.handle(request("/api/preset.json"));
    expect(attachment.headers.get("content-disposition")).toContain("hx-edit-unbound-demo.json");
  });

  it("handles actions and the preset JSON round trip", async () => {
    const service = api();
    const acted = await service.handle(postJson("/api/action", { name: "tempo", value: 130 }));
    const messages = await acted.json();
    expect(types(messages)).toEqual(["state", "dsp"]);
    const document = (await (await service.handle(request("/api/preset"))).json()) as {
      preset: { tempo: number; name: string };
    };
    expect(document.preset.tempo).toBe(130);
    expect(document.preset.name).toBe("US Deluxe - Offline Demo");
    const imported = await service.handle(postJson("/api/preset", document));
    expect(types(await imported.json())).toEqual(["state", "dsp"]);
    const bad = await service.handle(postJson("/api/action", { name: "tempo" }));
    expect(types(await bad.json())).toEqual(["notice"]);
  });

  it("serves the library import, export, IR and picture routes", async () => {
    const service = api();
    const boot = (await (await service.handle(request("/api/boot"))).json()) as unknown as ServerMessage[];
    const library = boot.find((message) => message.type === "library") as unknown as {
      library: { rows: { id: string }[] };
    };
    const identity = library.library.rows[0]?.id ?? "";
    expect(identity).toMatch(/^[0-9a-f]{64}$/);
    const exported = await service.handle(request(`/api/library/${identity}.nam`));
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-disposition")).toContain(".nam");
    expect((await exported.arrayBuffer()).byteLength).toBeGreaterThan(0);
    const imported = await service.handle(
      request("/api/library/import?name=Captured.nam", {
        method: "POST",
        body: namBytes() as unknown as BodyInit,
      }),
    );
    expect(types(await imported.json())).toContain("library");
    const ir = await service.handle(
      request("/api/library/ir?name=Test.wav", {
        method: "POST",
        body: wavFromSamples([0.1, 0.2]) as unknown as BodyInit,
      }),
    );
    expect(noticeText(await ir.json())).toContain("added to the demo IRs");
    const picture = await service.handle(postJson("/api/library/picture", { id: identity, data: "not-a-png" }));
    expect(types(await picture.json())).toEqual(["notice"]);
  });

  it("imports and conservatively exports a native Helix container", async () => {
    const service = api();
    const empty = await service.handle(request("/api/native/export.hls"));
    expect(empty.status).toBe(409);
    expect(types(await empty.json())).toEqual(["notice"]);
    const source = fs.readFileSync(path.join(ROOT, "test", "unit", "fixtures", "helix-synthetic.hlx"));
    const imported = await service.handle(
      request("/api/native/import?name=helix-synthetic.hlx", {
        method: "POST",
        body: source,
      }),
    );
    const messages = await imported.json();
    expect(types(messages)).toContain("notice");
    expect(noticeText(messages)).toContain("loaded from the native container");
    const exported = await service.handle(request("/api/native/export.hls"));
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-disposition")).toContain(".hls");
    expect((await exported.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it("serves sandboxed assets and refuses traversal and unknown hosts", async () => {
    const service = api();
    const asset = await service.handle(request("/assets/models/a.png"));
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await asset.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect((await service.handle(request("/assets/models/%2e%2e%2fsecret.png"))).status).toBe(404);
    expect((await service.handle(request("/assets/unknown/a.png"))).status).toBe(404);
    expect((await service.handle(request("/api/unknown"))).status).toBe(404);
  });

  it("is used by the app protocol instead of the Python proxy", async () => {
    const service = api();
    const rendererRoot = workspace();
    const handle = createAppProtocol({
      rendererRoot,
      backendUrl: "http://127.0.0.1:1/",
      bootConfig: { demo: true, live: false },
      localApi: service,
      fetchImpl: () => {
        throw new Error("the proxy must not be reached");
      },
    });
    const boot = await handle(new Request(`${APP_ORIGIN}/api/boot`));
    expect(types(await boot.json())).toContain("catalog");
    const asset = await handle(new Request(`${APP_ORIGIN}/assets/models/a.png`));
    expect(asset.status).toBe(200);
    expect(await (await handle(new Request(`${APP_ORIGIN}/api/boot.js`))).text()).toBe(
      'window.__HX_BOOT__ = {"demo":true,"live":false};\n',
    );
  });
});
