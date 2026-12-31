import {
  closeSync,
  ftruncateSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { wavFromSamples } from "../../src/domain/backend/ir";
import { LevelGuitarStore } from "../../src/main/services/LevelGuitarStore";
import {
  ListenRenders,
  listenCacheKey,
  listenDataFolder,
  pickListenSource,
  type ListenSource,
} from "../../src/main/services/LiveListenSource";

const roots: string[] = [];

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "hx-listen-source-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function namWav(file: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const dataBytes = 190 * 48000 * 2;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(48000, 24);
  header.writeUInt32LE(96000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  const fd = openSync(file, "w");
  try {
    writeSync(fd, header);
    ftruncateSync(fd, 44 + dataBytes);
  } finally {
    closeSync(fd);
  }
}

function options(root: string): {
  env: Record<string, string>;
  homeDir: string;
  platform: NodeJS.Platform;
} {
  return { env: { HOME: root, LOCALAPPDATA: root }, homeDir: root, platform: "linux" };
}

describe("A/B ListenSource", () => {
  it("picks the active guitar recording when its WAV is readable", async () => {
    const root = workspace();
    const folder = listenDataFolder(options(root));
    mkdirSync(folder, { recursive: true });
    const take = join(folder, "take.wav");
    writeFileSync(take, wavFromSamples([0.1, -0.1]));
    const store = new LevelGuitarStore({ folder });
    await store.save({
      guitars: [{ id: "g1", name: "Strat", peak: -19, when: "2026-01-01T00:00:00", file: take }],
      last: "g1",
    });
    expect(pickListenSource(options(root))).toEqual({
      kind: "guitar",
      path: take,
      name: "Strat",
      start: 0,
      seconds: null,
      peak: null,
    });
  });

  it("falls back to NAM's input when the saved guitar is missing and finds it by length", () => {
    const root = workspace();
    const folder = listenDataFolder(options(root));
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "level-guitars.json"),
      JSON.stringify({
        guitars: [
          {
            id: "gone",
            name: "Gone",
            peak: -20,
            when: "2026-01-01T00:00:00",
            file: join(folder, "level-guitars", "gone.wav"),
          },
        ],
        last: "gone",
      }),
    );
    const input = join(folder, "nam_v3_input.wav");
    namWav(input);
    expect(pickListenSource(options(root))).toMatchObject({
      kind: "nam",
      path: input,
      name: "NAM test guitar",
      start: 64,
      seconds: 6,
      peak: -14,
    });
  });

  it("returns null when neither a guitar nor NAM's input is usable", () => {
    expect(pickListenSource(options(workspace()))).toBeNull();
  });

  it("changes the cache key with source, capture and version inputs", () => {
    const root = workspace();
    const source: ListenSource = {
      kind: "guitar",
      path: join(root, "source.wav"),
      name: "G",
      start: 0,
      seconds: null,
      peak: null,
    };
    const capture = join(root, "capture.nam");
    const version = join(root, "version.wav");
    writeFileSync(source.path, "source");
    writeFileSync(capture, "capture");
    writeFileSync(version, "version");
    const base = listenCacheKey(source, capture, version);
    expect(listenCacheKey(source, capture, version)).toBe(base);
    expect(listenCacheKey({ ...source, start: 2 }, capture, version)).not.toBe(base);
    writeFileSync(capture, "capture changed");
    expect(listenCacheKey(source, capture, version)).not.toBe(base);
    writeFileSync(version, "version changed");
    expect(listenCacheKey(source, capture, version)).not.toBe(base);
    writeFileSync(source.path, "source changed");
    expect(listenCacheKey(source, capture, version)).not.toBe(base);
  });

  it("reuses complete pairs, rejects partial ones and prunes old folders", () => {
    const root = workspace();
    const renders = new ListenRenders(root, 2);
    mkdirSync(join(root, "complete"), { recursive: true });
    writeFileSync(join(root, "complete", "original.wav"), "o");
    writeFileSync(join(root, "complete", "pedal.wav"), "p");
    writeFileSync(join(root, "complete", "match.json"), JSON.stringify({ difference: 1 }));
    expect(renders.lookup("complete")).toMatchObject({ key: "complete", difference: 1 });
    mkdirSync(join(root, "partial"), { recursive: true });
    writeFileSync(join(root, "partial", "original.wav"), "o");
    expect(renders.lookup("partial")).toBeNull();
    const pruneRoot = join(root, "prune");
    const prune = new ListenRenders(pruneRoot, 2);
    for (const name of ["old1", "old2", "old3"]) {
      mkdirSync(join(pruneRoot, name), { recursive: true });
    }
    prune.prune();
    expect(readdirSync(pruneRoot)).toHaveLength(2);
  });
});
