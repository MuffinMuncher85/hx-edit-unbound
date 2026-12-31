import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createLibrary } from "../../src/main/services/LibraryDialogService";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function reply(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    async json() {
      return body;
    },
    async arrayBuffer() {
      return new ArrayBuffer(0);
    },
  };
}

function captureOutcome(name: string, state: "confirmed" | "unchanged") {
  return {
    operationId: 1,
    requestId: `req-${name}`,
    capture: { captureId: name, version: "original", contentIdentity: "a".repeat(64) },
    state,
    address: { storage: "ir-slot", number: 1 },
  };
}

describe("desktop drop intake", () => {
  it("reads each accepted file once and reports wrong-suffix and unresolved files separately", async () => {
    const folder = mkdtempSync(join(tmpdir(), "hx-drop-intake-"));
    roots.push(folder);
    const valid = join(folder, "valid.nam");
    const wrong = join(folder, "notes.txt");
    writeFileSync(valid, '{"architecture":"WaveNet"}');
    writeFileSync(wrong, "not a capture");
    const calls: { url: string; body: string }[] = [];
    const library = createLibrary({
      dialog: {} as never,
      nativeImage: {} as never,
      baseUrl: "http://127.0.0.1:9999/",
      fetchImpl: (async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, body: String(init?.body ?? "") });
        return reply([
          {
            type: "captureTransfer",
            name: basename(valid),
            drawer: "captures",
            outcome: captureOutcome(basename(valid), "confirmed"),
          },
          { type: "notice", text: `${basename(valid)} is now in User IR slot 1.` },
        ]);
      }) as unknown as typeof fetch,
    });
    const messages = await library.importDropped({
      kind: "captures",
      paths: [valid, wrong],
      unresolved: ["ghost.nam"],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain(`/api/library/capture?name=${basename(valid)}`);
    expect(calls[0]?.body).toBe('{"architecture":"WaveNet"}');
    expect(messages.filter((message) => message.type === "captureTransfer")).toHaveLength(1);
    const notices = messages.filter((message) => message.type === "notice").map((message) => message.text);
    expect(notices.join(" ")).toContain("only .nam captures");
    expect(notices.join(" ")).toContain("ghost.nam");
  });

  it("keeps one outcome per identical file and does not turn a refusal into an empty success", async () => {
    const folder = mkdtempSync(join(tmpdir(), "hx-drop-intake-"));
    roots.push(folder);
    const file = join(folder, "same.nam");
    writeFileSync(file, "{}");
    let calls = 0;
    const library = createLibrary({
      dialog: {} as never,
      nativeImage: {} as never,
      baseUrl: "http://127.0.0.1:9999/",
      fetchImpl: (async () => {
        calls += 1;
        return reply([
          {
            type: "captureTransfer",
            name: "same.nam",
            drawer: "captures",
            outcome: captureOutcome("same.nam", calls === 1 ? "confirmed" : "unchanged"),
          },
        ]);
      }) as unknown as typeof fetch,
    });
    const messages = await library.importDropped({ kind: "captures", paths: [file, file] });
    expect(calls).toBe(2);
    expect(
      messages.filter((message) => message.type === "captureTransfer").map((message) => message.outcome.state),
    ).toEqual(["confirmed", "unchanged"]);
    const unresolved = await library.importDropped({ kind: "captures", paths: [], unresolved: ["missing.nam"] });
    expect(unresolved).toHaveLength(1);
    expect(unresolved[0]).toMatchObject({ type: "notice" });
    expect(calls).toBe(2);
  });

  it("refuses an unreadable file with a file-specific notice before posting anything", async () => {
    const folder = mkdtempSync(join(tmpdir(), "hx-drop-intake-"));
    roots.push(folder);
    const missing = join(folder, "gone.nam");
    let calls = 0;
    const library = createLibrary({
      dialog: {} as never,
      nativeImage: {} as never,
      baseUrl: "http://127.0.0.1:9999/",
      fetchImpl: (async () => {
        calls += 1;
        return reply([]);
      }) as unknown as typeof fetch,
    });
    const messages = await library.importDropped({ kind: "captures", paths: [missing] });
    expect(calls).toBe(0);
    expect(messages[0]).toMatchObject({ type: "notice" });
    if (messages[0]?.type === "notice") expect(messages[0].text).toContain("gone.nam");
  });
});
