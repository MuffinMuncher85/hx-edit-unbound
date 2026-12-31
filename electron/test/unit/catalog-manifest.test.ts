import { describe, expect, it } from "vitest";

import {
  CATALOG_PROFILE,
  HLX_MEMBERS,
  SOURCE_MEMBERS,
  memberCapabilities,
  validateCatalogManifest,
  type CatalogMemberRecord,
  type CatalogSnapshot,
} from "../../src/domain/backend/catalog/catalogManifest";

function member(name: string): CatalogMemberRecord {
  return { name, bytes: 1, sha256: "a".repeat(64), capabilities: memberCapabilities(name) };
}

function manifest(overrides: Partial<CatalogSnapshot> = {}): CatalogSnapshot {
  return {
    generationId: "gen-1",
    schemaVersion: 1,
    catalogProfile: CATALOG_PROFILE,
    createdAt: "2026-12-30T00:00:00.000Z",
    members: SOURCE_MEMBERS.map(member),
    floorArtMap: {
      file: "floor-art-map.json",
      bytes: 2,
      sha256: "b".repeat(64),
      pictureSet: "hx-unbound-model-icons-v1",
    },
    integrity: { algorithm: "sha256", manifestSha256: "c".repeat(64) },
    ...overrides,
  };
}

describe("catalog manifest contract", () => {
  it("accepts every allowlisted member with its fixed capability groups", () => {
    expect(validateCatalogManifest(manifest())).toEqual([]);
    expect(SOURCE_MEMBERS.length).toBe(24);
    expect(memberCapabilities("HelixModelDefs.bin")).toEqual(["core"]);
    expect(memberCapabilities("Helix.sym")).toEqual(["live", "hlx", "floorArt"]);
    expect(memberCapabilities("amp.models")).toEqual(["hlx"]);
    expect(memberCapabilities("HelixModelDefs.bin")).not.toContain("hlx");
    expect(HLX_MEMBERS).toHaveLength(20);
  });

  it("rejects duplicate member names", () => {
    const errors = validateCatalogManifest(manifest({ members: [member("Helix.sym"), member("Helix.sym")] }));
    expect(errors.join(" | ")).toContain("listed more than once");
  });

  it("rejects path escapes and names outside the fixed member table", () => {
    for (const name of ["../evil.bin", "icons_models/amp.png", "arbitrary.txt", "Helix.sym/../x", ""]) {
      const errors = validateCatalogManifest(manifest({ members: [member(name)] }));
      expect(errors.join(" | "), name).toContain("not a known catalog member");
    }
  });

  it("rejects an unsupported catalog profile", () => {
    const errors = validateCatalogManifest(manifest({ catalogProfile: "hx-edit-3.80" }));
    expect(errors.join(" | ")).toContain("HX Edit 3.82 catalog profile is not recognised");
  });

  it("requires identity, schema version, a valid timestamp and bounded member fields", () => {
    expect(validateCatalogManifest(manifest({ generationId: "../escape" })).join(" | ")).toContain(
      "generation identifier",
    );
    expect(validateCatalogManifest(manifest({ schemaVersion: 99 })).join(" | ")).toContain("schema version");
    expect(validateCatalogManifest(manifest({ createdAt: "not a date" })).join(" | ")).toContain("timestamp");
    const bad = manifest({ members: [{ ...member("Helix.sym"), bytes: -1, sha256: "xyz" }] });
    const errors = validateCatalogManifest(bad).join(" | ");
    expect(errors).toContain("invalid byte length");
    expect(errors).toContain("invalid SHA-256 digest");
  });

  it("rejects member capability groups that do not match the fixed table", () => {
    const bad = manifest({ members: [{ ...member("HelixModelDefs.bin"), capabilities: ["hlx"] }] });
    expect(validateCatalogManifest(bad).join(" | ")).toContain("invalid capability groups");
    const extra = manifest({ members: [{ ...member("Helix.sym"), capabilities: ["live", "hlx"] }] });
    expect(validateCatalogManifest(extra).join(" | ")).toContain("invalid capability groups");
  });

  it("requires the Floor map record and the manifest integrity record", () => {
    expect(
      validateCatalogManifest(
        manifest({ floorArtMap: { file: "x.json", bytes: 0, sha256: "z", pictureSet: "" } }),
      ).join(" | "),
    ).toContain("Floor art map file name");
    expect(
      validateCatalogManifest(manifest({ integrity: { algorithm: "sha256", manifestSha256: "bad" } })).join(" | "),
    ).toContain("manifest integrity record");
    expect(validateCatalogManifest(manifest({ members: [] }))).toEqual([]);
  });

  it("rejects values that are not objects", () => {
    for (const value of [null, "text", 1, []]) {
      expect(validateCatalogManifest(value).length).toBeGreaterThan(0);
    }
  });
});
