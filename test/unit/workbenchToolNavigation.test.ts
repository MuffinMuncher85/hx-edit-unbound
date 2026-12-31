import { describe, expect, it } from "vitest";

import { classicEditorReturn } from "../../src/renderer/workbench/services/LayoutViewRailModels";

describe("Classic+ Editor return", () => {
  it("targets the open tool only in Classic+ and returns to the chain view", () => {
    expect(classicEditorReturn({ layout: "classicplus", full: "library" })).toBe("library");
    expect(classicEditorReturn({ layout: "classicplus", half: "look" })).toBe("look");
    expect(classicEditorReturn({ layout: "classicplus", full: "", half: "tones" })).toBe("tones");
    expect(classicEditorReturn({ layout: "workbench", full: "library" })).toBeNull();
    expect(classicEditorReturn({ layout: "stage", full: "library" })).toBeNull();
    expect(classicEditorReturn({ layout: "classicplus" })).toBeNull();
    expect(classicEditorReturn(null)).toBeNull();
  });
});
