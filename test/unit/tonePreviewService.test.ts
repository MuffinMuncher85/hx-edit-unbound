import { describe, expect, it } from "vitest";

import {
  endTone3000,
  previewTone3000,
  toggleCapturePreview,
} from "../../src/renderer/workbench/services/TonePreviewService";

describe("capture preview requests", () => {
  it("routes local capture audition through the library slot action", () => {
    const asks: unknown[] = [];
    const ask = (name: string, value?: unknown) => asks.push([name, value]);
    toggleCapturePreview(ask, "capture-1", false);
    toggleCapturePreview(ask, "capture-1", true);
    expect(asks).toEqual([
      ["levels", { do: "pick", arg: "capture-1" }],
      ["levels", { do: "end" }],
    ]);
  });

  it("routes TONE3000 preview and stop through the live tray's shared preview path", () => {
    const asks: unknown[] = [];
    const ask = (name: string, value?: unknown) => asks.push([name, value]);
    previewTone3000(ask);
    endTone3000(ask, "capture-1");
    expect(asks).toEqual([
      ["tray", { do: "preview" }],
      ["tray", { do: "end", trial: "capture-1" }],
    ]);
  });
});
