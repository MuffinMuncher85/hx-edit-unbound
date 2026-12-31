import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { INamProcessor, NamConvertInput, NamConvertOutput } from "../../src/domain/backend/nam";
import { NamSidecarConverter } from "../../src/main/services/NamConverterAdapter";

const folders: string[] = [];
async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-nam-adapter-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

function fakeClient(
  convert: (input: NamConvertInput, output: string) => NamConvertOutput | Promise<NamConvertOutput>,
): INamProcessor {
  return {
    async convert(input: NamConvertInput): Promise<NamConvertOutput> {
      const output = String(input.workspace) + "/out.wav";
      return convert(input, output);
    },
    optimize: () => Promise.resolve({}),
    render: () => Promise.resolve({}),
    measure: () => Promise.resolve({}),
    levelReady: () => Promise.resolve({ ok: true }),
    levelRecord: () => Promise.resolve({ ok: true }),
    toolsDownload: () => Promise.resolve({}),
    cancel: () => {},
    dispose: () => Promise.resolve(),
  };
}

describe("NamSidecarConverter", () => {
  it("checks the converter and optional sidecar files", async () => {
    const folder = await workspace();
    const converter = join(folder, "nam2ir.py");
    const sidecar = join(folder, "server.py");
    await writeFile(converter, "");
    const adapter = new NamSidecarConverter({ client: fakeClient(() => ({})), converter, sidecar });
    expect(adapter.available()).toBe(false);
    await writeFile(sidecar, "");
    expect(adapter.available()).toBe(true);
  });

  it("writes the .nam to a temporary folder, runs the sidecar and returns its WAV", async () => {
    const folder = await workspace();
    const converter = join(folder, "nam2ir.py");
    await writeFile(converter, "");
    const seen: NamConvertInput[] = [];
    const client = fakeClient(async (input, output) => {
      seen.push(input);
      expect(Array.from(await readFile(String(input.files[0])))).toEqual([1, 2, 3]);
      await writeFile(output, new Uint8Array([9, 8, 7]));
      return { paths: [output] };
    });
    const adapter = new NamSidecarConverter({ client, converter, workspace: folder });
    expect(Array.from(await adapter.convert(new Uint8Array([1, 2, 3]), "My Capture.nam"))).toEqual([9, 8, 7]);
    expect(seen[0]).toMatchObject({ converter, namOnly: true });
    expect(seen[0]?.files[0]).toMatch(/My Capture\.nam$/);
    expect((await readdir(folder)).filter((name) => name.startsWith("hx-nam-convert-"))).toEqual([]);
  });

  it("accepts the entries fallback and refuses an empty result", async () => {
    const folder = await workspace();
    const converter = join(folder, "nam2ir.py");
    await writeFile(converter, "");
    const client = fakeClient(async (_input, output) => {
      await writeFile(output, new Uint8Array([4]));
      return { entries: [{ path: output }] };
    });
    const adapter = new NamSidecarConverter({ client, converter, workspace: folder });
    expect(Array.from(await adapter.convert(new Uint8Array([1]), "x.nam"))).toEqual([4]);
    const empty = new NamSidecarConverter({
      client: fakeClient(() => ({ entries: [] })),
      converter,
      workspace: folder,
    });
    await expect(empty.convert(new Uint8Array([1]), "x.nam")).rejects.toThrow("did not produce an IR");
  });
});
