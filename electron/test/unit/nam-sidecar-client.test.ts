import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { NamJobProgress } from "../../src/domain/backend/nam";
import { NamSidecarClient, NamSidecarError, type NamSidecarOptions } from "../../src/main/services/NamSidecarClient";

const STUB = resolve(process.cwd(), "test/unit/fixtures/nam-sidecar-stub.mjs");
const clients: NamSidecarClient[] = [];

function createClient(options: Partial<NamSidecarOptions> = {}): NamSidecarClient {
  const client = new NamSidecarClient({ command: process.execPath, script: STUB, ...options });
  clients.push(client);
  return client;
}

async function failureOf(promise: Promise<unknown>): Promise<NamSidecarError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof NamSidecarError) return error;
    throw error;
  }
  throw new Error("Expected the request to fail.");
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.dispose()));
});

describe("NamSidecarClient", () => {
  it("routes every INamProcessor method and correlates out-of-order replies", async () => {
    const client = createClient();
    expect(await client.convert({ files: [], workspace: "/ws", tag: "convert" })).toMatchObject({
      method: "convert",
      echoed: "convert",
    });
    expect(
      await client.optimize({ fitter: "f", capture: "c", source: "s", version: "v", tag: "optimize" }),
    ).toMatchObject({ method: "optimize", echoed: "optimize" });
    expect(
      await client.render({
        fitter: "f",
        capture: "c",
        version: "v",
        source: "s",
        out: "/out",
        tag: "render",
      }),
    ).toMatchObject({ method: "render", echoed: "render" });
    expect(await client.measure({ diPath: "/di.wav", tag: "measure" })).toMatchObject({
      method: "measure",
      echoed: "measure",
    });
    expect(await client.levelReady({ tag: "level-ready" }, { jobId: "ready-job" })).toMatchObject({
      method: "level_ready",
      echoed: "level-ready",
      jobId: "ready-job",
    });
    expect(
      await client.levelRecord(
        { seconds: 10, keepPath: "/tmp/take.wav", tag: "level-record" },
        { jobId: "record-job" },
      ),
    ).toMatchObject({
      method: "level_record",
      echoed: "level-record",
      jobId: "record-job",
    });
    expect(await client.toolsDownload({ converter: "/nam2ir.py", tag: "tools" })).toMatchObject({
      method: "tools_download",
      echoed: "tools",
    });
    const [slow, fast] = await Promise.all([
      client.convert({ files: [], workspace: "/ws", tag: "slow", delayMs: 60 }),
      client.convert({ files: [], workspace: "/ws", tag: "fast", delayMs: 0 }),
    ]);
    expect(slow).toMatchObject({ echoed: "slow" });
    expect(fast).toMatchObject({ echoed: "fast" });
  });

  it("answers ping and ignores non-JSON lines on stdout", async () => {
    const client = createClient();
    expect(await client.ping()).toMatchObject({ pong: true, protocol: 1 });
    expect(await client.convert({ files: [], workspace: "/ws", tag: "garbage", garbage: true })).toMatchObject({
      echoed: "garbage",
    });
  });

  it("reports progress notifications for the matching job", async () => {
    const client = createClient();
    const progress: NamJobProgress[] = [];
    const result = await client.convert(
      { files: [], workspace: "/ws", tag: "progress", progress: true },
      { jobId: "job-progress", onProgress: (event) => progress.push(event) },
    );
    expect(progress.map((event) => event.percent)).toEqual([10, 50]);
    expect(progress.map((event) => event.message)).toEqual(["first", "second"]);
    expect(progress.every((event) => event.jobId === "job-progress" && event.stage === "test")).toBe(true);
    expect(result).toMatchObject({ echoed: "progress", jobId: "job-progress" });
  });

  it("rejects a server error and keeps serving later requests", async () => {
    const client = createClient();
    const failure = await failureOf(client.convert({ files: [], workspace: "/ws", fail: true, reason: "bad capture" }));
    expect(failure.code).toBe("operation_failed");
    expect(failure.message).toBe("convert failed: bad capture");
    expect(await client.convert({ files: [], workspace: "/ws", tag: "after-error" })).toMatchObject({
      echoed: "after-error",
    });
  });

  it("cancels a running job by job id", async () => {
    const client = createClient();
    const pending = client.convert(
      { files: [], workspace: "/ws", slow: true, tag: "slow" },
      { jobId: "cancel-me", onProgress: () => undefined },
    );
    client.cancel("cancel-me");
    expect((await failureOf(pending)).code).toBe("cancelled");
    expect(await client.convert({ files: [], workspace: "/ws", tag: "after-cancel" })).toMatchObject({
      echoed: "after-cancel",
    });
  });

  it("disposes pending work and rejects later requests", async () => {
    const client = createClient();
    const pending = client.convert({ files: [], workspace: "/ws", slow: true }, { jobId: "dispose-me" });
    const disposing = client.dispose();
    expect((await failureOf(pending)).code).toBe("disposed");
    await disposing;
    expect((await failureOf(client.ping())).code).toBe("disposed");
  });

  it("surfaces stderr and restarts after the child exits", async () => {
    const lines: string[] = [];
    const client = createClient({ onStderr: (line) => lines.push(line) });
    const failure = await failureOf(client.convert({ files: [], workspace: "/ws", crash: true }));
    expect(failure.code).toBe("sidecar_exited");
    expect(lines).toContain("stub crash");
    expect(await client.convert({ files: [], workspace: "/ws", tag: "restarted" })).toMatchObject({
      echoed: "restarted",
    });
  });

  it("reports a spawn failure", async () => {
    const client = createClient({ command: resolve(process.cwd(), "test/unit/fixtures/not-a-command") });
    expect((await failureOf(client.ping())).code).toBe("spawn_failed");
  });
});
