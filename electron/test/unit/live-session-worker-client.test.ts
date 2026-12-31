import path from "node:path";
import { describe, expect, it } from "vitest";

import { LiveSessionWorkerClient, LiveWorkerError } from "../../src/main/services/LiveSessionWorkerClient";
import { emptySnapshot, reduceServerSnapshot } from "../../src/renderer/workbench/services/ServerSnapshotStore";

const STUB = path.resolve(__dirname, "fixtures", "live-worker-stub.mjs");

function client(openBrowser?: (url: string) => boolean | Promise<boolean>): LiveSessionWorkerClient {
  return new LiveSessionWorkerClient(STUB, openBrowser);
}

function turnValue(messages: unknown): { value: unknown; max: number } {
  const list = messages as { type: string; text: string }[];
  const notice = list.find((message) => message.type === "notice");
  if (!notice) throw new Error("no notice");
  return JSON.parse(notice.text) as { value: unknown; max: number };
}

describe("the live session worker client", () => {
  it("opens the session and exposes boot messages, folders, documents and status", async () => {
    const worker = client();
    try {
      const opened = await worker.open({ resources: "/res", rendererRoot: "/renderer" });
      expect(opened.folders).toEqual({ models: "/models" });
      expect(opened.boot).toEqual([{ type: "catalog" }]);
      expect(worker.folders).toEqual({ models: "/models" });
      expect(await worker.bootMessages()).toEqual([{ type: "notice", text: "fresh boot" }]);
      expect(await worker.presetDocument()).toEqual({ format: "live-test" });
      expect(await worker.deviceStatus()).toEqual({ live: true, model: "Helix Floor", changed: false });
      expect(await worker.importDocument({ format: "x" })).toEqual([{ type: "notice", text: "document imported" }]);
      expect(await worker.importNativeData(new Uint8Array([1]), "a.hlx")).toEqual([
        { type: "notice", text: "native imported" },
      ]);
      const exported = await worker.exportNativeData(".hlx");
      expect(exported?.[0]).toBe("Preset.hlx");
      expect(exported?.[1]).toEqual(new Uint8Array([9, 8]));
      expect(await worker.importNamData(new Uint8Array([1]), "capture.nam")).toEqual([
        { type: "notice", text: "nam imported" },
      ]);
      expect(await worker.importCaptureData(new Uint8Array([2]), "capture.nam")).toEqual([
        { type: "notice", text: "capture imported" },
      ]);
      expect(await worker.importIrData(new Uint8Array([3]), "impulse.wav")).toEqual([
        { type: "notice", text: "ir imported" },
      ]);
      expect(await worker.importDemoPicture({ id: "abc", data: "AA==" })).toEqual([
        { type: "notice", text: "picture imported" },
      ]);
      const nam = await worker.exportNamData("a".repeat(64));
      expect(nam?.[0]).toBe("Capture.nam");
      expect(nam?.[1]).toEqual(new Uint8Array([5, 6]));
      expect(await worker.libraryView()).toEqual({ rows: [] });
    } finally {
      await worker.close();
    }
  });

  it("serialises requests and recovers from a failed one", async () => {
    const worker = client();
    try {
      await worker.open({ resources: "/res", rendererRoot: "/renderer" });
      const results = await Promise.all([
        worker.handle({ name: "turn", value: 1 }),
        worker.handle({ name: "turn", value: 2 }),
        worker.handle({ name: "turn", value: 3 }),
      ]);
      expect(results.map((messages) => turnValue(messages))).toEqual([
        { value: 1, max: 1 },
        { value: 2, max: 1 },
        { value: 3, max: 1 },
      ]);
      await expect(worker.handle({ name: "fail" })).rejects.toBeInstanceOf(LiveWorkerError);
      expect(turnValue(await worker.handle({ name: "turn", value: 4 }))).toEqual({ value: 4, max: 1 });
    } finally {
      await worker.close();
    }
  });

  it("asks the main process to open the authorize URL and returns its boolean", async () => {
    const opened: string[] = [];
    const worker = client(async (url) => {
      opened.push(url);
      return true;
    });
    try {
      await worker.open({ resources: "/res", rendererRoot: "/renderer" });
      const answer = await worker.handle({ name: "openUrl", value: { url: "https://www.tone3000.com/oauth" } });
      expect(JSON.parse((answer[0] as { text: string }).text)).toEqual({ opened: true });
      expect(opened).toEqual(["https://www.tone3000.com/oauth"]);
    } finally {
      await worker.close();
    }
  });

  it("answers a failed browser opener with false instead of hanging the worker", async () => {
    const worker = client(async () => {
      throw new Error("no browser");
    });
    try {
      await worker.open({ resources: "/res", rendererRoot: "/renderer" });
      const answer = await worker.handle({ name: "openUrl", value: { url: "https://www.tone3000.com/oauth" } });
      expect(JSON.parse((answer[0] as { text: string }).text)).toEqual({ opened: false });
      expect(turnValue(await worker.handle({ name: "turn", value: 5 }))).toEqual({ value: 5, max: 1 });
    } finally {
      await worker.close();
    }
  });
});

describe("the live session worker client event push", () => {
  it("forwards an unsolicited live event to the message sink", async () => {
    const worker = client();
    const received: { type: string; text?: string }[] = [];
    worker.setMessageSink((messages) => received.push(...(messages as { type: string; text?: string }[])));
    try {
      await worker.open({ resources: "/res", rendererRoot: "/renderer" });
      await worker.handle({ name: "emitEvent" });
      expect(received).toContainEqual({ type: "notice", text: "unit changed" });
    } finally {
      await worker.close();
    }
  });

  it("forwards a preset-reload event and the renderer ignores its stale revision", async () => {
    const worker = client();
    const received: unknown[] = [];
    worker.setMessageSink((messages) => received.push(...messages));
    try {
      await worker.open({ resources: "/res", rendererRoot: "/renderer" });
      await worker.handle({ name: "emitReload" });
      let snapshot = emptySnapshot(true);
      for (const message of received) snapshot = reduceServerSnapshot(snapshot, message);
      expect(snapshot.state?.blocks).toEqual([{ id: "fresh" }]);
      expect(snapshot.state?.epoch).toBe("live-2");
      expect(snapshot.state?.revision).toBe(1);
    } finally {
      await worker.close();
    }
  });
});
