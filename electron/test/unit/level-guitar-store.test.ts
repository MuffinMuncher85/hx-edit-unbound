import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LevelGuitarStore } from "../../src/main/services/LevelGuitarStore";

const folders: string[] = [];

async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-level-guitars-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

describe("LevelGuitarStore", () => {
  it("migrates the single legacy take and keeps its record", async () => {
    const folder = await workspace();
    await writeFile(join(folder, "level-guitar.json"), JSON.stringify({ peak: -21, when: "2026-01-01T00:00:00" }));
    await writeFile(join(folder, "level-take.wav"), "RIFF");
    const store = new LevelGuitarStore({ folder });
    expect(store.load()).toMatchObject({
      last: "g1",
      guitars: [{ id: "g1", name: "My guitar", peak: -21, file: join(folder, "level-take.wav") }],
    });
  });

  it("persists named takes and names duplicates", async () => {
    const folder = await workspace();
    const takes = join(folder, "level-guitars");
    await mkdir(takes, { recursive: true });
    const file = join(takes, "g1-one.wav");
    await writeFile(file, "RIFF");
    const store = new LevelGuitarStore({ folder, now: () => new Date("2026-02-03T04:05:06.000Z") });
    const data = { guitars: [{ id: "g1", name: "Strat", peak: -18, when: store.nowText(), file }], last: "g1" };
    await store.save(data);
    expect(store.load()).toEqual(data);
    expect(store.nameFor("", data)).toBe("My guitar");
    expect(
      store.nameFor("", { guitars: [{ id: "g2", name: "My guitar", peak: -18, when: "", file }], last: null }),
    ).toBe("Guitar 2");
    expect(store.nameFor("  a   very long name  ", data).length).toBeLessThanOrEqual(40);
    const saved = JSON.parse(await readFile(join(folder, "level-guitars.json"), "utf8")) as {
      guitars: unknown[];
      last: string;
    };
    expect(saved).toMatchObject({ last: "g1", guitars: [{ id: "g1", name: "Strat" }] });
  });

  it("retains a record whose file disappeared so the scan can report it", async () => {
    const folder = await workspace();
    const takes = join(folder, "level-guitars");
    await mkdir(takes, { recursive: true });
    const missing = join(takes, "gone.wav");
    await writeFile(
      join(folder, "level-guitars.json"),
      JSON.stringify({
        guitars: [{ id: "g1", name: "Gone", peak: -20, when: "2026-01-01T00:00:00", file: missing }],
        last: "g1",
      }),
    );
    expect(new LevelGuitarStore({ folder }).load().guitars).toHaveLength(1);
  });

  it("deletes only files under the store folder", async () => {
    const folder = await workspace();
    const file = join(folder, "level-take.wav");
    await writeFile(file, "x");
    const outside = await workspace();
    const outsideFile = join(outside, "keep.wav");
    await writeFile(outsideFile, "keep");
    const store = new LevelGuitarStore({ folder });
    store.deleteTake(file);
    store.deleteTake(outsideFile);
    await expect(readFile(outsideFile, "utf8")).resolves.toBe("keep");
  });
});
