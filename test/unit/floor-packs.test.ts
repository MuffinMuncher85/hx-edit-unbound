import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { FloorPackDownloads } from "../../src/main/services/floor/FloorPacks";

const folders: string[] = [];
const artZip = readFileSync(resolve(__dirname, "../fixtures/floor-packs/art-pack.zip"));
const captureZip = readFileSync(resolve(__dirname, "../fixtures/floor-packs/capture-pack.zip"));
const evilZip = readFileSync(resolve(__dirname, "../fixtures/floor-packs/evil-pack.zip"));
const sha = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-floor-packs-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

function assets(zip: Uint8Array, variant: "named" | "captures", inside: string[], digest = sha(zip)) {
  return {
    [variant]: {
      name: `${variant}.zip`,
      sha: digest,
      size: zip.length,
      repo: "test/repo",
      tag: "test-tag",
      inside,
    },
  };
}

function fetchZip(zip: Uint8Array): typeof fetch {
  return (async () =>
    new Response(Uint8Array.from(zip).buffer, {
      status: 200,
      headers: { "content-length": String(zip.length) },
    })) as unknown as typeof fetch;
}

describe("Art pack downloads", () => {
  it("checks the archive, extracts only the pictures inside its folder and replaces the target", async () => {
    const folder = await workspace();
    const states: { phase?: string; running: boolean; error?: string | null; count?: number }[] = [];
    const downloads = new FloorPackDownloads({
      dataFolder: folder,
      assets: assets(artZip, "named", ["named"]),
      fetchImpl: fetchZip(artZip),
      onUpdate: (state) => states.push({ ...state }),
    });
    expect(downloads.start("named")).toBe(true);
    expect(downloads.start("named")).toBe(false);
    await downloads.wait();
    expect(downloads.state()).toMatchObject({
      running: false,
      phase: "done",
      count: 1,
      folder: join(folder, "art", "real-gear", "named"),
    });
    expect(states.some((state) => state.phase === "unzipping")).toBe(true);
    const target = join(folder, "art", "real-gear", "named");
    expect(readdirSync(target)).toEqual(["a.png"]);
    expect(existsSync(join(folder, "art", "real-gear", "b.txt"))).toBe(false);
    expect(existsSync(join(folder, "art", "real-gear", "evil.png"))).toBe(false);
  });

  it("rejects an archive with a path-traversal picture and writes nothing", async () => {
    const folder = await workspace();
    const downloads = new FloorPackDownloads({
      dataFolder: folder,
      assets: assets(evilZip, "named", ["named"]),
      fetchImpl: fetchZip(evilZip),
    });
    downloads.start("named");
    await downloads.wait();
    expect(downloads.state()).toMatchObject({
      running: false,
      error: expect.stringContaining("invalid relative path"),
    });
    expect(existsSync(join(folder, "art", "evil.png"))).toBe(false);
    expect(existsSync(join(folder, "art", "real-gear", "named"))).toBe(false);
  });

  it("keeps the previous pack when the checksum is wrong", async () => {
    const folder = await workspace();
    const target = join(folder, "art", "real-gear", "named");
    await mkdir(target, { recursive: true });
    await writeFile(join(target, "old.png"), "old");
    const downloads = new FloorPackDownloads({
      dataFolder: folder,
      assets: assets(artZip, "named", ["named"], "0".repeat(64)),
      fetchImpl: fetchZip(artZip),
    });
    downloads.start("named");
    await downloads.wait();
    expect(downloads.state()).toMatchObject({ running: false, error: expect.stringContaining("checksum") });
    expect(readdirSync(target)).toEqual(["old.png"]);
  });

  it("removes the partial and temporary files after a cancelled download", async () => {
    const folder = await workspace();
    const target = join(folder, "art", "real-gear", "named");
    await mkdir(target, { recursive: true });
    await writeFile(join(target, "old.png"), "old");
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchImpl = (() =>
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })) as unknown as typeof fetch;
    const downloads = new FloorPackDownloads({
      dataFolder: folder,
      assets: assets(artZip, "named", ["named"]),
      fetchImpl,
    });
    downloads.start("named");
    downloads.cancel();
    resolveFetch?.(
      new Response(Uint8Array.from(artZip).buffer, {
        status: 200,
        headers: { "content-length": String(artZip.length) },
      }),
    );
    await downloads.wait();
    expect(downloads.state()).toMatchObject({ running: false, cancelled: true });
    expect(readdirSync(target)).toEqual(["old.png"]);
    expect(existsSync(`${target}.zip.part`)).toBe(false);
    expect(existsSync(`${target}.new`)).toBe(false);
  });

  it("requires the full capture picture set", async () => {
    const folder = await workspace();
    const downloads = new FloorPackDownloads({
      dataFolder: folder,
      assets: assets(captureZip, "captures", ["nam-gear-art", "full"]),
      fetchImpl: fetchZip(captureZip),
      captureIcons: () => ["one", "two"],
    });
    downloads.start("captures");
    await downloads.wait();
    expect(downloads.state()).toMatchObject({
      running: false,
      count: 2,
      folder: join(folder, "art", "nam-gear-art", "full"),
    });
    expect(readdirSync(join(folder, "art", "nam-gear-art", "full")).sort()).toEqual(["one.png", "two.png"]);
  });
});
