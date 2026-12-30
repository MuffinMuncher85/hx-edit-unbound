// The managed catalog contract: the supported HX Edit 3.82 profile, its fixed member names and capability
// groups, the snapshot manifest shape, and structural validation. Pure: no filesystem access or hashing.

import { MODEL_FILES } from "../helix/hlxModels";
import { isRecord } from "./catalogRecord";

/** The only metadata baseline this build accepts. It is a compatibility label, not a folder name. */
export const CATALOG_PROFILE = "hx-edit-3.82";
const CATALOG_MANIFEST_SCHEMA_VERSION = 1;
export const CATALOG_STATE_SCHEMA_VERSION = 1;
export const FLOOR_ART_MAP_FILE = "floor-art-map.json";
export const FLOOR_ART_PICTURE_SET = "hx-unbound-model-icons-v1";

export const CORE_MEMBERS = ["HelixModelDefs.bin", "HX_ModelCatalog.bin", "HelixControls.json"] as const;
export const SYMBOL_MEMBER = "Helix.sym";
export const HLX_MEMBERS = ["HX_ModelCatalog.json", ...MODEL_FILES] as const;
export const SOURCE_MEMBERS = [...CORE_MEMBERS, SYMBOL_MEMBER, ...HLX_MEMBERS] as const;

export type CatalogCapability = "core" | "live" | "hlx" | "floorArt";

export interface CatalogMemberRecord {
  name: string;
  bytes: number;
  sha256: string;
  capabilities: CatalogCapability[];
}

interface CatalogFloorArtMap {
  file: string;
  bytes: number;
  sha256: string;
  pictureSet: string;
}

interface CatalogIntegrity {
  algorithm: "sha256";
  manifestSha256: string;
}

export interface CatalogSnapshot {
  generationId: string;
  schemaVersion: number;
  catalogProfile: string;
  createdAt: string;
  members: CatalogMemberRecord[];
  floorArtMap: CatalogFloorArtMap;
  integrity: CatalogIntegrity;
}

const HEX_DIGEST = /^[0-9a-f]{64}$/;
const GENERATION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SOURCE_MEMBER_SET: ReadonlySet<string> = new Set(SOURCE_MEMBERS);

/** The capability groups a fixed member contributes to; unknown names contribute to nothing. */
export function memberCapabilities(name: string): CatalogCapability[] {
  if ((CORE_MEMBERS as readonly string[]).includes(name)) return ["core"];
  if (name === SYMBOL_MEMBER) return ["live", "hlx", "floorArt"];
  if ((HLX_MEMBERS as readonly string[]).includes(name)) return ["hlx"];
  return [];
}

/** Whether a value is a whole number of bytes (zero allowed; negative or fractional is not). */
function isByteLength(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Whether a value is a lowercase 64-character SHA-256 digest. */
function isDigest(value: unknown): value is string {
  return typeof value === "string" && HEX_DIGEST.test(value);
}

/** Whether a value has the same capability groups the fixed member table assigns to its name. */
function capabilitiesMatch(name: string, value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  const expected = memberCapabilities(name);
  if (value.length !== expected.length) return false;
  return expected.every((capability, index) => value[index] === capability);
}

/** Structural validation for one member record; returns error messages and never throws. */
function memberErrors(member: unknown, seen: Set<string>): string[] {
  if (!isRecord(member)) return ["A member record is not an object."];
  const name = member.name;
  if (typeof name !== "string" || !SOURCE_MEMBER_SET.has(name)) {
    return [`Member "${String(name)}" is not a known catalog member.`];
  }
  const errors: string[] = [];
  if (seen.has(name)) errors.push(`Member "${name}" is listed more than once.`);
  seen.add(name);
  if (!isByteLength(member.bytes)) errors.push(`Member "${name}" has an invalid byte length.`);
  if (!isDigest(member.sha256)) errors.push(`Member "${name}" has an invalid SHA-256 digest.`);
  if (!capabilitiesMatch(name, member.capabilities)) {
    errors.push(`Member "${name}" has invalid capability groups.`);
  }
  return errors;
}

/** Validation for the generated Floor art map record. */
function floorArtErrors(value: unknown): string[] {
  if (!isRecord(value)) return ["The Floor art map record is missing."];
  const errors: string[] = [];
  if (value.file !== FLOOR_ART_MAP_FILE) errors.push("The Floor art map file name is not supported.");
  if (!isByteLength(value.bytes)) errors.push("The Floor art map has an invalid byte length.");
  if (!isDigest(value.sha256)) errors.push("The Floor art map has an invalid SHA-256 digest.");
  if (typeof value.pictureSet !== "string" || !value.pictureSet)
    errors.push("The Floor art picture set is not recorded.");
  return errors;
}

/** Validate a parsed manifest; returns every problem found and an empty array for a valid one. */
export function validateCatalogManifest(value: unknown): string[] {
  if (!isRecord(value)) return ["The catalog manifest is not an object."];
  const errors: string[] = [];
  if (typeof value.generationId !== "string" || !GENERATION_ID.test(value.generationId)) {
    errors.push("The generation identifier is invalid.");
  }
  if (value.schemaVersion !== CATALOG_MANIFEST_SCHEMA_VERSION) {
    errors.push(`Unsupported catalog manifest schema version: ${String(value.schemaVersion)}.`);
  }
  if (value.catalogProfile !== CATALOG_PROFILE) {
    errors.push("The HX Edit 3.82 catalog profile is not recognised.");
  }
  if (typeof value.createdAt !== "string" || Number.isNaN(Date.parse(value.createdAt))) {
    errors.push("The catalog creation timestamp is invalid.");
  }
  if (!Array.isArray(value.members)) {
    errors.push("The catalog member list is missing.");
  } else {
    const seen = new Set<string>();
    for (const member of value.members) errors.push(...memberErrors(member, seen));
  }
  errors.push(...floorArtErrors(value.floorArtMap));
  if (
    !isRecord(value.integrity) ||
    value.integrity.algorithm !== "sha256" ||
    !isDigest(value.integrity.manifestSha256)
  ) {
    errors.push("The manifest integrity record is invalid.");
  }
  return errors;
}

/** The exact string whose SHA-256 is recorded as the manifest digest: the manifest without its integrity. */
export function manifestDigestInput(manifest: Omit<CatalogSnapshot, "integrity">): string {
  const members = [...manifest.members]
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    .map((member) => ({
      name: member.name,
      bytes: member.bytes,
      sha256: member.sha256,
      capabilities: [...member.capabilities],
    }));
  return JSON.stringify({
    generationId: manifest.generationId,
    schemaVersion: manifest.schemaVersion,
    catalogProfile: manifest.catalogProfile,
    createdAt: manifest.createdAt,
    members,
    floorArtMap: {
      file: manifest.floorArtMap.file,
      bytes: manifest.floorArtMap.bytes,
      sha256: manifest.floorArtMap.sha256,
      pictureSet: manifest.floorArtMap.pictureSet,
    },
  });
}
