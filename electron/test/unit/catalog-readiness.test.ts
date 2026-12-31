import { describe, expect, it } from "vitest";

import {
  CORE_MEMBERS,
  HLX_MEMBERS,
  SOURCE_MEMBERS,
  SYMBOL_MEMBER,
} from "../../src/domain/backend/catalog/catalogManifest";
import { coreUsable, deriveCatalogReadiness } from "../../src/domain/backend/catalog/catalogReadiness";

const ALL = [...SOURCE_MEMBERS];

function byCapability(readiness: ReturnType<typeof deriveCatalogReadiness>, capability: string) {
  return readiness.find((item) => item.capability === capability);
}

describe("catalog capability readiness", () => {
  it("reports every capability available for a complete snapshot", () => {
    const readiness = deriveCatalogReadiness({ structurallyValid: true, members: ALL, floorArtPictures: true });
    expect(readiness.map((item) => [item.capability, item.state])).toEqual([
      ["core", "available"],
      ["live", "available"],
      ["hlx", "available"],
      ["floorArt", "available"],
    ]);
    for (const item of readiness) expect(item.missing).toEqual([]);
    expect(coreUsable(readiness)).toBe(true);
  });

  it("keeps an optional .hlx omission from changing Core, Live or Floor Art", () => {
    const withoutHlx = ALL.filter((name) => !(HLX_MEMBERS as readonly string[]).includes(name));
    const readiness = deriveCatalogReadiness({ structurallyValid: true, members: withoutHlx, floorArtPictures: true });
    expect(byCapability(readiness, "core")?.state).toBe("available");
    expect(byCapability(readiness, "live")?.state).toBe("available");
    expect(byCapability(readiness, "floorArt")?.state).toBe("available");
    const hlx = byCapability(readiness, "hlx");
    expect(hlx?.state).toBe("incomplete");
    expect(hlx?.missing).toContain("HX_ModelCatalog.json");
    expect(hlx?.missing).toContain("amp.models");
    expect(hlx?.reason).toContain(".hlx");
  });

  it("marks Live and .hlx incomplete when the symbol table is missing, but keeps Core", () => {
    const withoutSymbol = ALL.filter((name) => name !== SYMBOL_MEMBER);
    const readiness = deriveCatalogReadiness({
      structurallyValid: true,
      members: withoutSymbol,
      floorArtPictures: true,
    });
    expect(byCapability(readiness, "core")?.state).toBe("available");
    expect(byCapability(readiness, "live")?.missing).toContain(SYMBOL_MEMBER);
    expect(byCapability(readiness, "hlx")?.missing).toContain(SYMBOL_MEMBER);
    expect(byCapability(readiness, "floorArt")?.state).toBe("incomplete");
  });

  it("reports Core incomplete when a Core member is missing and makes Core unusable", () => {
    const readiness = deriveCatalogReadiness({
      structurallyValid: true,
      members: ALL.filter((name) => name !== CORE_MEMBERS[0]),
      floorArtPictures: true,
    });
    const core = byCapability(readiness, "core");
    expect(core?.state).toBe("incomplete");
    expect(core?.missing).toEqual([CORE_MEMBERS[0]]);
    expect(coreUsable(readiness)).toBe(false);
  });

  it("marks all capabilities invalid for a structurally invalid snapshot", () => {
    const readiness = deriveCatalogReadiness({ structurallyValid: false, members: ALL, floorArtPictures: true });
    expect(readiness.every((item) => item.state === "invalid")).toBe(true);
    expect(coreUsable(readiness)).toBe(false);
  });

  it("reports only Floor Art incomplete when its bundled pictures are missing", () => {
    const readiness = deriveCatalogReadiness({ structurallyValid: true, members: ALL, floorArtPictures: false });
    expect(byCapability(readiness, "floorArt")?.state).toBe("incomplete");
    expect(byCapability(readiness, "floorArt")?.missing).toContain("bundled Floor art pictures");
    expect(byCapability(readiness, "core")?.state).toBe("available");
    expect(byCapability(readiness, "hlx")?.state).toBe("available");
  });
});
