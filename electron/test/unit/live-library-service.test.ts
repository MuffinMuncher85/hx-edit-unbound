import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { inspectPayload } from "../../src/domain/backend/live/floorInventory";
import { wavFromSamples } from "../../src/domain/backend/ir";
import { parseIconRules, pickerGroups } from "../../src/domain/backend/library";
import type { DemoLibraryView, NamConverterPort } from "../../src/domain/backend/session/types";
import {
  LiveLibraryService,
  liveLibraryFolder,
  type LiveLibraryOptions,
} from "../../src/main/services/LiveLibraryService";
import type { ServerMessage } from "../../src/shared/protocol/messages";

const RULES = parseIconRules({
  icons: [
    { id: "amp_icon", group: "amp", keywords: ["deluxe"] },
    { id: "pedal_icon", group: "pedal", keywords: ["screamer"] },
    { id: "generic_amp", group: "amp", keywords: [] },
    { id: "generic_pedal", group: "pedal", keywords: [] },
    { id: "generic_rig", group: "rig", keywords: [] },
    { id: "generic_cab", group: "cab", keywords: [] },
    { id: "generic_other", group: "other", keywords: [] },
  ],
  weak: [],
  generic: {
    amp: ["generic_amp"],
    pedal: ["generic_pedal"],
    rig: ["generic_rig"],
    cab: ["generic_cab"],
    other: ["generic_other"],
  },
});

function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function nam(gear = "amp", weights: number[] = [0.1, 0.2]): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      architecture: "WaveNet",
      weights,
      metadata: { gear_type: gear },
    }),
  );
}

function png(width = 16, height = 16): Uint8Array {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return new Uint8Array(bytes);
}

function noticeOf(messages: ServerMessage[]): string {
  return messages
    .filter((message) => message.type === "notice")
    .map((message) => message.text)
    .join(" ");
}

function libraryOf(messages: ServerMessage[]): DemoLibraryView {
  const found = messages.find((message) => message.type === "library") as unknown as
    { library: DemoLibraryView } | undefined;
  if (!found) throw new Error("no library message");
  return found.library;
}

function makeService(folder: string, options: Partial<LiveLibraryOptions> = {}): LiveLibraryService {
  return new LiveLibraryService({
    folder,
    iconRules: RULES,
    pickerGroups: pickerGroups(RULES),
    knownIcons: RULES.iconIds,
    now: () => new Date(2026, 0, 2, 12, 0, 0),
    ...options,
  });
}

describe("the live library service", () => {
  let root: string;
  let folder: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "hx-live-library-"));
    folder = join(root, "NAM Library");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps imported captures across sessions and builds the Workbench view", async () => {
    const service = makeService(folder);
    const data = nam("amp", [0.1, 0.2]);
    const messages = await service.importNam(data, "Deluxe Reverb.nam");
    const library = libraryOf(messages);
    const identity = sha256Hex(data);
    expect(library.rows).toHaveLength(1);
    expect(library.rows[0]).toMatchObject({
      id: identity,
      name: "Deluxe Reverb",
      gear: "amp",
      gearLabel: "Amp",
      icon: "amp_icon",
      instrument: "guitar",
    });
    expect(library.groups.map((group) => group.label)).toEqual(["Amps", "Amp + cab", "Cabs", "Pedals", "Other gear"]);
    expect(library.pictures).toEqual({});
    expect(readFileSync(join(folder, `${identity}.nam`))).toEqual(Buffer.from(data));
    expect(
      makeService(folder)
        .view()
        .rows.map((row) => row.id),
    ).toEqual([identity]);

    const again = await service.importNam(data, "Another Name.nam");
    expect(libraryOf(again).rows).toHaveLength(1);
    expect(noticeOf(again)).toContain("already in the NAM library");
    expect(noticeOf(again)).toContain("Floor conversion is not available");
  });

  it("applies checked metadata edits, uploaded pictures and removal", async () => {
    const service = makeService(folder);
    const imported = await service.importNam(nam("pedal", [0.3]), "Tube Screamer.nam");
    const id = libraryOf(imported).rows[0]!.id;
    expect(libraryOf(imported).rows[0]?.icon).toBe("pedal_icon");

    let answer = await service.handle("library", { do: "gear", id, value: "amp" });
    expect(libraryOf(answer).rows[0]).toMatchObject({ gear: "amp", gearLabel: "Amp", icon: "generic_amp" });
    answer = await service.handle("library", { do: "gear", id, value: "synth" });
    expect(answer[0]?.type).toBe("notice");
    expect(service.repository.entries()[id]?.gear).toBe("amp");
    answer = await service.handle("library", { do: "instrument", id, value: "bass" });
    expect(libraryOf(answer).rows[0]).toMatchObject({ instrument: "bass", instrumentChosen: true });
    answer = await service.handle("library", { do: "icon", id, value: "amp_icon" });
    expect(libraryOf(answer).rows[0]?.icon).toBe("amp_icon");
    answer = await service.handle("library", { do: "icon", id, value: "missing_icon" });
    expect(answer[0]?.type).toBe("notice");
    expect(noticeOf(await service.handle("library", { do: "openSource", id }))).toContain("source page");

    const picture = png();
    const pictureId = `u_${sha256Hex(picture).slice(0, 16)}`;
    answer = service.importPicture({ id, data: Buffer.from(picture).toString("base64") });
    const uploaded = libraryOf(answer);
    expect(uploaded.rows[0]?.icon).toBe(pictureId);
    expect(uploaded.pictures[pictureId]).toMatch(/^data:image\/png;base64,/);
    expect(uploaded.groups[0]).toMatchObject({ label: "Your pictures", uploaded: true, ids: [pictureId] });

    answer = await service.handle("library", { do: "iconDelete", id: null, value: pictureId });
    const cleared = libraryOf(answer);
    expect(cleared.pictures).toEqual({});
    expect(cleared.rows[0]?.icon).toBe("generic_amp");
    expect((await service.handle("library", { do: "iconDelete", id: null, value: "amp_icon" }))[0]?.type).toBe(
      "notice",
    );

    answer = await service.handle("library", { do: "remove", id });
    expect(libraryOf(answer).rows).toEqual([]);
    expect(service.exportNam(id)).toBeNull();
    expect(existsSync(join(folder, `${id}.nam`))).toBe(false);
  });

  it("validates imports and reports the deferred Floor operations", async () => {
    const service = makeService(folder);
    const data = nam("amp", [0.4]);
    const imported = await service.importNam(data, "Deluxe Reverb.nam");
    const id = libraryOf(imported).rows[0]!.id;
    expect(service.exportNam(id)?.[0]).toBe("Deluxe Reverb.nam");
    expect(service.exportNam(id)?.[1]).toEqual(data);
    expect(service.exportNam("f".repeat(64))).toBeNull();

    expect(noticeOf(await service.importNam(new TextEncoder().encode("not json"), "bad.nam"))).toContain(
      "NAM file refused",
    );
    expect(noticeOf(await service.importNam(data, "bad.wav"))).toContain("Choose a valid .nam file.");
    expect(noticeOf(await service.importNam(new Uint8Array(), "empty.nam"))).toContain("Choose a valid .nam file.");
    expect(noticeOf(service.importPicture({ id, data: "not-a-png" }))).toContain("Invalid image.");
    expect(noticeOf(service.importPicture({ id: "missing", data: "AA==" }))).toContain("not found for this picture");

    const wav = wavFromSamples([0.1, 0.2]);
    expect(noticeOf(service.importIr(wav, "Lead IR.wav"))).toContain("not available in this live session yet");
    expect(noticeOf(service.importIr(new TextEncoder().encode("nope"), "lead.wav"))).toContain("not a usable IR WAV");
    expect(noticeOf(service.importIr(wav, "lead.mp3"))).toContain("Choose a valid .wav impulse response.");

    const capture = await service.importCapture(nam("amp", [0.5]), "Capture.nam");
    expect(libraryOf(capture).rows.some((row) => row.name === "Capture")).toBe(true);
    expect(noticeOf(capture)).toContain("Installing a capture in a Floor slot is not available");
    expect(noticeOf(await service.importCapture(new TextEncoder().encode("no"), "bad.nam"))).toContain(
      "NAM file refused",
    );

    for (const action of ["levels", "clear", "prefs"] as const) {
      expect((await service.handle(action, { do: "open", page: "library" }))[0]?.type).toBe("notice");
    }
  });

  it("keeps captures without a converter and registers converted payloads", async () => {
    const plain = await makeService(folder).importNam(nam("amp", [0.6]), "Plain.nam");
    expect(noticeOf(plain)).toContain("Floor conversion is not available");
    expect(libraryOf(plain).rows.some((row) => row.name === "Plain")).toBe(true);

    const wav = wavFromSamples([0.1, 0.2]);
    const converter: NamConverterPort = { available: () => true, convert: async () => wav };
    const converted = makeService(folder, { converter });
    const imported = await converted.importNam(nam("amp", [0.7]), "Converted.nam");
    const id = libraryOf(imported).rows.find((row) => row.name === "Converted")!.id;
    expect(noticeOf(imported)).toContain("Floor profile is ready");
    const contentId = inspectPayload(wav).contentId;
    expect(
      converted.repository.setSlotInventory({
        epoch: 1,
        state: "verified",
        entries: [[4, contentId]],
        remembered: [],
      }),
    ).toBe(true);
    expect(converted.repository.entries()[id]?.irSlots).toEqual([4]);

    const failing = makeService(folder, {
      converter: {
        available: () => true,
        convert: async () => {
          throw new Error("nam2ir failed");
        },
      },
    });
    const failed = await failing.importNam(nam("amp", [0.8]), "Failed.nam");
    expect(noticeOf(failed)).toContain("was not converted for the Floor");
    expect(libraryOf(failed).rows.some((row) => row.name === "Failed")).toBe(true);
  });

  it("resolves the NAM library folder from the worker environment", () => {
    const appData = join(root, "appdata");
    const env = { HOME: root, USERPROFILE: root, LOCALAPPDATA: appData };
    const base = process.platform === "darwin" ? join(root, "Library", "Application Support") : appData;
    expect(liveLibraryFolder(env)).toBe(join(base, "HX Edit NAM", "NAM Library"));
  });
});
