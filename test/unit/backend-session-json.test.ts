import { describe, expect, it } from "vitest";
import type { ServerMessage } from "../../src/shared/protocol/messages";

import { DemoSessionService, type DemoPresetDocument, type SessionCatalog } from "../../src/domain/backend";
import { sessionCatalog } from "./fixtures/sessionCatalog";

function session(): DemoSessionService {
  return new DemoSessionService(sessionCatalog());
}

function noticeText(messages: ServerMessage[]): string {
  const first = messages[0];
  expect(first?.type).toBe("notice");
  return first?.type === "notice" ? first.text : "";
}

function prepared(): { demo: DemoSessionService; document: DemoPresetDocument } {
  const demo = session();
  return { demo, document: demo.presetDocument() };
}

describe("demo preset JSON", () => {
  it("round-trips edits, assignments and looks", async () => {
    const { demo } = prepared();
    await demo.handle({ name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 6.5 } });
    await demo.handle({ name: "assign", value: { dsp: 0, id: "block0", field: "controller", key: "Drive", value: 1 } });
    await demo.handle({ name: "look", value: { scope: "default", category: "default", scene: "studio" } });
    const document = demo.presetDocument();
    expect(document.format).toBe("hx-edit-unbound-demo");
    expect(document.blocks.map((block) => block.model)).toEqual([
      "HD2_AmpUSDeluxeVib",
      "HD2_Cab1x12USDeluxe",
      "HD2_DelaySimpleDelay",
      "HD2_ReverbPlate",
    ]);
    const restored = session();
    const result = await restored.importDocument(document);
    expect(result[0]?.type).toBe("state");
    expect(restored.state.values.Drive).toBe(6.5);
    expect(restored.state.blocks.filter((block) => block.id.startsWith("block")).map((block) => block.model)).toEqual(
      document.blocks.map((block) => block.model),
    );
    expect(restored.state.assign?.controls.Drive?.controller).toBe(1);
    expect((restored.look.assign as { default: string }).default).toBe("studio");
    expect(restored.snapshotValues[0]?.["0:block0"]?.values.Drive).toBe(6.5);
  });

  it("rejects an unknown model without replacing the current state", async () => {
    const { demo, document } = prepared();
    const before = demo.state.preset.name;
    const bad = document.blocks[0];
    if (bad) bad.model = "HD2_UnknownWriteTarget";
    expect(noticeText(await demo.importDocument(document))).toBe(
      "Invalid preset JSON: block model or position refused.",
    );
    expect(demo.state.preset.name).toBe(before);
  });

  it("rejects malformed settings, snapshot values and controller assignments", async () => {
    const { demo, document } = prepared();
    const badSettings = { ...document, settings: [] };
    expect(noticeText(await demo.importDocument(badSettings))).toContain("malformed look preferences");

    const badValues = structuredClone(document);
    const record = badValues.snapshotValues[0]?.["0:block0"];
    if (record) record.values.Drive = 99;
    expect(noticeText(await demo.importDocument(badValues))).toContain("parameter out of range");

    const badAssignments = structuredClone(document);
    const assignment = badAssignments.assignments["0:block0"];
    if (assignment?.controls.Drive) assignment.controls.Drive.controller = 11;
    expect(noticeText(await demo.importDocument(badAssignments))).toContain("controller assignments refused");

    const wrongCount = structuredClone(document);
    wrongCount.snapshotValues = wrongCount.snapshotValues.slice(0, 1);
    expect(noticeText(await demo.importDocument(wrongCount))).toContain("inconsistent snapshot count");
  });

  it("fills missing snapshot values from the imported blocks", async () => {
    const demo = session();
    await demo.handle({ name: "set", value: { dsp: 0, id: "block0", key: "Drive", value: 6.5 } });
    const document = demo.presetDocument();
    delete (document as Partial<DemoPresetDocument>).snapshotValues;
    const restored = session();
    expect((await restored.importDocument(document))[0]?.type).toBe("state");
    expect(restored.state.values.Drive).toBe(0.5);
    expect(restored.snapshotValues).toHaveLength(document.snapshots.length);
  });

  it("refuses unsupported formats, bad names and duplicate block positions", async () => {
    const { demo, document } = prepared();
    expect(noticeText(await demo.importDocument({ ...document, format: "other" }))).toContain("Unsupported JSON");
    const badName = structuredClone(document);
    badName.preset.name = " ";
    expect(noticeText(await demo.importDocument(badName))).toContain("check the name");
    const duplicate = structuredClone(document);
    duplicate.blocks.push({ ...duplicate.blocks[0]!, id: "block9", position: 1 });
    expect(noticeText(await demo.importDocument(duplicate))).toContain("block model or position refused");
    const tooMany = structuredClone(document);
    tooMany.blocks = Array.from({ length: 9 }, (_, index) => ({
      ...tooMany.blocks[0]!,
      dsp: 0 as const,
      id: `block${index}`,
      position: index === 8 ? 0 : index,
      path: index === 8 ? 1 : 0,
    }));
    expect(noticeText(await demo.importDocument(tooMany))).toContain("at most eight blocks per DSP");
  });

  it("accepts a document built without the preset format only through the error", async () => {
    const demo = session();
    expect(noticeText(await demo.importDocument({ format: "hx-edit-unbound-demo", version: 1 }))).toContain(
      "check the name",
    );
  });
});
