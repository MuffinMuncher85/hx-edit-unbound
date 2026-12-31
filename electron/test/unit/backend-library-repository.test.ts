import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LibraryRepository, CatalogError } from "../../src/main/services/LibraryRepository";
import { LibraryViewStore } from "../../src/main/services/LibraryViewStore";
import { defaultViewState, versionFileName } from "../../src/domain/backend/library";

function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function nam(gear = "amp", weights: number[] = [0.1, 0.2]): Buffer {
  return Buffer.from(JSON.stringify({ architecture: "WaveNet", weights, metadata: { gear_type: gear } }));
}

function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

describe("LibraryRepository persistence", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "hx-library-test-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function makeRepository(options: ConstructorParameters<typeof LibraryRepository>[1] = {}): LibraryRepository {
    return new LibraryRepository(join(root, "library"), {
      now: () => new Date(2026, 0, 2, 12, 0, 0),
      ...options,
    });
  }

  it("keeps one entry per capture hash with its first name, gear and source", () => {
    const repository = makeRepository();
    let changes = 0;
    repository.subscribe(() => {
      changes += 1;
    });
    const data = nam("pedal_amp");
    const first = repository.addData(data, "Plexi Crunch 42.nam", { source: "file" });
    expect(first.identity).toBe(sha256Hex(data));
    expect(first.isNew).toBe(true);
    expect(changes).toBe(1);
    expect(repository.entries()[first.identity]).toMatchObject({
      name: "Plexi Crunch 42",
      irName: "Plexi Crunch 42",
      gear: "pedal",
      source: "file",
      added: "2026-01-02",
    });
    expect(readFileSync(join(repository.folder, `${first.identity}.nam`))).toEqual(data);

    const second = repository.addData(data, "Other Name.nam", { source: "file" });
    expect(second).toEqual({ identity: first.identity, isNew: false });
    expect(changes).toBe(2);
    expect(Object.keys(repository.entries())).toEqual([first.identity]);
    expect(repository.entries()[first.identity]?.name).toBe("Plexi Crunch 42");

    const siteData = nam("amp", [0.3]);
    const site = repository.addData(siteData, "Site.nam", { source: "https://www.tone3000.com/tones/42" });
    repository.addData(siteData, "Site.nam", { source: "file" });
    expect(repository.entries()[site.identity]?.source).toBe("https://www.tone3000.com/tones/42");

    const beforeSilent = changes;
    repository.addData(nam("amp", [0.4]), "Silent.nam", { source: "file", notify: false });
    expect(changes).toBe(beforeSilent);
    repository.changed();
    expect(changes).toBe(beforeSilent + 1);
  });

  it("refuses to overwrite a damaged or unreadable catalog", () => {
    const repository = makeRepository();
    const data = nam("amp", [0.1]);
    const { identity } = repository.addData(data, "Deluxe.nam", { gear: "amp", source: "file" });
    const secondPath = join(root, "Plexi.nam");
    writeFileSync(secondPath, nam("amp", [0.2]));
    for (const damaged of [
      Buffer.from(""),
      Buffer.from('{"truncated": '),
      Buffer.from("[]"),
      Buffer.from([0xff, 0xfe, 0x00]),
    ]) {
      writeFileSync(repository.catalogPath, damaged);
      expect(repository.entries()).toEqual({});
      expect(() => repository.add(secondPath)).toThrow(CatalogError);
      expect(() => repository.update(identity, { name: "x" })).toThrow(CatalogError);
      expect(() => repository.resetGear(identity)).toThrow(CatalogError);
      expect(() => repository.remove(identity)).toThrow(CatalogError);
      expect(readFileSync(repository.catalogPath)).toEqual(damaged);
      expect(existsSync(join(repository.folder, `${identity}.nam`))).toBe(true);
      expect(readdirSync(repository.folder).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    }
    expect(repository.catalogProblem()).toBe("its list of captures is damaged");
  });

  it("reads a byte-order-mark catalog and keeps the previous one as a backup", () => {
    const repository = makeRepository();
    const { identity } = repository.addData(nam("amp", [0.5]), "Deluxe.nam", { name: "Deluxe Reverb", source: "file" });
    expect(existsSync(repository.backupPath)).toBe(false);
    const saved = readFileSync(repository.catalogPath, "utf8");
    writeFileSync(repository.catalogPath, `\uFEFF${saved}`, "utf8");
    expect(repository.entries()[identity]?.name).toBe("Deluxe Reverb");
    repository.update(identity, { name: "Deluxe" });
    const backup = JSON.parse(readFileSync(repository.backupPath, "utf8").replace(/^\uFEFF/, "")) as Record<
      string,
      { name: string }
    >;
    expect(backup[identity]?.name).toBe("Deluxe Reverb");
    expect(repository.entries()[identity]?.name).toBe("Deluxe");
    expect(readdirSync(repository.folder).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("leaves the capture file when the catalog write fails", () => {
    const repository = makeRepository();
    const { identity } = repository.addData(nam("amp", [0.6]), "Deluxe.nam", { source: "file" });
    const spy = vi.spyOn(repository, "writeCatalog").mockImplementation(() => {
      throw new Error("disk full");
    });
    expect(() => repository.remove(identity)).toThrow("disk full");
    expect(existsSync(join(repository.folder, `${identity}.nam`))).toBe(true);
    spy.mockRestore();
    expect(Object.keys(repository.entries())).toEqual([identity]);
  });

  it("rejects unsafe export names and a changed original", () => {
    const repository = makeRepository();
    const data = nam("amp", [0.7]);
    const { identity } = repository.addData(data, "Plexi.nam", { source: "file" });
    const outDir = join(root, "export");
    for (const name of ["../outside", "..\\outside", "C:\\outside", "nested/name", "NAM:stream"]) {
      const entries = repository.readCatalog();
      (entries[identity] as Record<string, unknown>)["irName"] = name;
      repository.writeCatalog(entries);
      expect(() => repository.export(identity, outDir)).toThrow();
      expect(existsSync(outDir)).toBe(false);
    }
    const entries = repository.readCatalog();
    (entries[identity] as Record<string, unknown>)["irName"] = "Deluxe";
    repository.writeCatalog(entries);
    writeFileSync(join(repository.folder, `${identity}.nam`), '{"changed":true}');
    expect(() => repository.export(identity, outDir)).toThrow("Kept NAM no longer matches its library identity");
    expect(existsSync(outDir)).toBe(false);

    writeFileSync(join(repository.folder, `${identity}.nam`), data);
    const exported = repository.export(identity, outDir);
    expect(exported.endsWith("Deluxe.nam")).toBe(true);
    expect(readFileSync(exported)).toEqual(data);
  });

  it("updates gear override and resets it from the source gear", () => {
    const repository = makeRepository();
    const { identity } = repository.addData(nam("amp", [0.8]), "Plexi.nam", { source: "file" });
    repository.update(identity, { gear: "pedal", name: "  Plexi Lead  " });
    expect(repository.entries()[identity]).toMatchObject({
      gear: "pedal",
      sourceGear: "amp",
      gearOverride: "pedal",
      name: "Plexi Lead",
    });
    expect(() => repository.update(identity, { gear: "synth" })).toThrow("Unknown type: synth");
    repository.resetGear(identity);
    expect(repository.entries()[identity]).toMatchObject({ gear: "amp" });
    expect(repository.entries()[identity]?.gearOverride).toBeUndefined();
    expect(repository.entries()[identity]?.sourceGear).toBe("amp");

    repository.setInstrument(identity, "bass");
    expect(repository.entries()[identity]?.instrument).toBe("bass");
    expect(() => repository.setInstrument(identity, "synth")).toThrow("Unknown instrument: synth");
    repository.setInstrument(identity, "");
    expect(repository.entries()[identity]?.instrument).toBeUndefined();
  });

  it("keeps versions with Python file names, quality, default and exports", () => {
    const repository = makeRepository();
    const { identity } = repository.addData(nam("amp", [0.9]), "Plexi.nam", { source: "file" });
    const made = join(root, "made.nam");
    const madeData = Buffer.from("optimized");
    writeFileSync(made, madeData);
    expect(repository.addVersion(identity, "light16", made, { error: 0.123456789, converter: "x".repeat(100) })).toBe(
      "light16",
    );
    expect(repository.versionPath(identity, "light16")).toBe(
      join(repository.folder, versionFileName(identity, "light16")),
    );
    expect(readFileSync(repository.versionPath(identity, "light16"))).toEqual(madeData);
    expect(repository.entries()[identity]?.versions).toMatchObject({
      light16: {
        size: madeData.length,
        converter: "x".repeat(80),
        error: 0.123457,
        quality: "different",
        added: "2026-01-02",
      },
    });
    expect(repository.defaultVersion(identity)).toBe("original");
    expect(() => repository.addVersion(identity, "bogus", made)).toThrow("Unknown version: bogus");
    expect(() => repository.setDefault(identity, "pedal")).toThrow("This capture has no such version.");
    repository.setDefault(identity, "light16");
    expect(repository.defaultVersion(identity)).toBe("light16");

    const madePedal = join(root, "made.wav");
    writeFileSync(madePedal, Buffer.from("pedal"));
    repository.addVersion(identity, "pedal", madePedal, { error: 0.5 });
    expect(repository.versionPath(identity, "pedal").endsWith(".pedal.wav")).toBe(true);
    const outDir = join(root, "out");
    const exported = repository.exportVersion(identity, "light16", outDir);
    expect(exported.endsWith("Plexi L16.nam")).toBe(true);
    expect(readFileSync(exported)).toEqual(madeData);
    expect(repository.exportVersion(identity, "pedal", outDir).endsWith("Plexi PED.wav")).toBe(true);

    repository.setDefault(identity, "pedal");
    expect(repository.removeVersion(identity, "pedal")).toBe(true);
    expect(repository.removeVersion(identity, "pedal")).toBe(false);
    expect(repository.defaultVersion(identity)).toBe("original");
    expect(existsSync(repository.versionPath(identity, "pedal"))).toBe(false);

    const empty = join(root, "empty.nam");
    writeFileSync(empty, "");
    expect(() => repository.addVersion(identity, "light14", empty)).toThrow("The optimized version is empty");
  });

  it("keeps a kept WAV, attaches its original and trains only with that original", () => {
    const repository = makeRepository();
    mkdirSync(repository.folder, { recursive: true });
    const identity = "ab".repeat(32);
    writeFileSync(join(repository.folder, `${identity}.wav`), Buffer.from("RIFF floor copy"));
    repository.writeCatalog({
      [identity]: { name: "Klon Gain=0", irName: "Klon Gain=0", gear: "pedal", format: ".wav", legacy: true },
    });
    expect(repository.entries()[identity]?.canTrain).toBe(false);
    expect(() => repository.export(identity, join(root, "out"), true)).toThrow("This capture has no original .nam");
    const originalPath = join(root, "Klon Gain=0.nam");
    const originalData = Buffer.from('{"weights":[1]}');
    writeFileSync(originalPath, originalData);
    const kept = repository.attachOriginal(identity, originalPath);
    expect(kept).toBe(sha256Hex(originalData));
    const entry = repository.entries()[identity];
    expect(entry).toMatchObject({ canTrain: true, format: ".wav", original: kept });
    expect(Object.keys(repository.entries())).toEqual([identity]);
    const exported = repository.export(identity, join(root, "out"), true);
    expect(exported.endsWith("Klon Gain=0.nam")).toBe(true);
    expect(readFileSync(exported)).toEqual(originalData);
    expect(repository.attachOriginal(identity, originalPath)).toBe(kept);
    writeFileSync(join(repository.folder, `${kept}.nam`), '{"changed": 1}');
    expect(() => repository.export(identity, join(root, "again"), true)).toThrow(
      "Kept NAM no longer matches its library identity",
    );
    repository.remove(identity);
    expect(readdirSync(repository.folder).filter((name) => name.endsWith(".nam") || name.endsWith(".wav"))).toEqual([]);
  });

  it("does not attach an original already kept as its own entry", () => {
    const repository = makeRepository();
    const originalPath = join(root, "Mesa.nam");
    writeFileSync(originalPath, '{"weights": [2]}');
    const own = repository.add(originalPath);
    const identity = "cd".repeat(32);
    mkdirSync(repository.folder, { recursive: true });
    writeFileSync(join(repository.folder, `${identity}.wav`), "RIFF floor copy");
    const entries = repository.readCatalog();
    entries[identity] = { name: "Mesa", irName: "Mesa", format: ".wav" };
    repository.writeCatalog(entries);
    expect(() => repository.attachOriginal(identity, originalPath)).toThrow("That .nam is already in the library");
    expect(() => repository.attachOriginal(own.identity, originalPath)).toThrow(
      "Only a kept WAV takes an original .nam",
    );
  });

  it("keeps uploaded pictures once, validates them and clears chosen icons", () => {
    const repository = makeRepository({ isKnownIcon: (identity) => identity === "wah_pedal" });
    const { identity } = repository.addData(nam("pedal"), "TS9.nam", { source: "file" });
    const picture = png(16, 16);
    const pictureId = repository.addPicture(picture);
    expect(pictureId).toBe(`u_${sha256Hex(picture).slice(0, 16)}`);
    expect(repository.addPicture(picture)).toBe(pictureId);
    expect(repository.uploadedPictures()).toEqual([pictureId]);
    expect(existsSync(join(repository.folder, "pictures", `${pictureId}.png`))).toBe(true);
    repository.setIcon(identity, pictureId);
    expect(repository.entries()[identity]?.icon).toBe(pictureId);
    expect(() => repository.setIcon(identity, "not_a_picture")).toThrow("Unknown icon: not_a_picture");
    expect(repository.removePicture(pictureId)).toBe(1);
    expect(repository.entries()[identity]?.icon).toBeUndefined();
    expect(repository.uploadedPictures()).toEqual([]);
    repository.setIcon(identity, "wah_pedal");
    expect(repository.entries()[identity]?.icon).toBe("wah_pedal");
    repository.setIcon(identity, "");
    expect(repository.entries()[identity]?.icon).toBeUndefined();
    expect(() => repository.removePicture("not_uploaded")).toThrow("Only uploaded icons can be deleted.");
    expect(() => repository.addPicture(Buffer.from("not a png"))).toThrow(
      "The picture must be a PNG made by the library window.",
    );
    expect(() => repository.addPicture(png(257, 16))).toThrow("The picture must be at most 256 pixels a side.");
    const tooBig = Buffer.alloc(512 * 1024 + 1);
    png(16, 16).copy(tooBig);
    expect(() => repository.addPicture(tooBig)).toThrow("The picture must be a PNG made by the library window.");
  });
});

describe("LibraryViewStore persistence", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "hx-library-view-test-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("saves only the kept view fields and validates changes against the catalog", () => {
    const store = new LibraryViewStore(join(root, "library"));
    expect(store.state()).toEqual(defaultViewState());
    expect(
      store.update(
        { query: "plex", filter: "pedal", layout: "grid", sortKey: "gear", sortDirection: -1, selected: "abc" },
        new Set(["abc"]),
      ),
    ).toBe(true);
    expect(store.state()).toMatchObject({
      query: "plex",
      filter: "pedal",
      layout: "grid",
      sortKey: "gear",
      sortDirection: -1,
      selected: "abc",
      revision: 1,
    });
    expect(JSON.parse(readFileSync(store.viewFile, "utf8"))).toEqual({
      filter: "pedal",
      instrument: "*",
      layout: "grid",
      sortKey: "gear",
      sortDirection: -1,
    });
    const reopened = new LibraryViewStore(join(root, "library"));
    expect(reopened.state()).toMatchObject({
      filter: "pedal",
      layout: "grid",
      sortKey: "gear",
      sortDirection: -1,
      selected: null,
      query: "",
      revision: 0,
    });
    expect(store.update({ selected: "missing" }, new Set(["abc"]))).toBe(false);
    expect(store.state().selected).toBe("abc");
    expect(store.update({ filter: "nope" }, new Set(["abc"]))).toBe(false);
  });
});
