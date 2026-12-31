// Pure capability readiness for a managed catalog snapshot. Core, Live, .hlx and Floor Art are derived
// independently from the member names and the snapshot's structural validity; no editable state is kept.

import { CORE_MEMBERS, HLX_MEMBERS, SYMBOL_MEMBER, type CatalogCapability } from "./catalogManifest";

type ReadinessState = "available" | "incomplete" | "invalid";

export interface FeatureReadiness {
  capability: CatalogCapability;
  state: ReadinessState;
  missing: string[];
  reason: string;
}

export interface CatalogReadinessInput {
  structurallyValid: boolean;
  /** Names of the members recorded by a structurally valid snapshot. */
  members: readonly string[];
  /** Whether the application's bundled Floor art pictures needed by the generated map exist. */
  floorArtPictures?: boolean;
}

const LABELS: Record<CatalogCapability, string> = {
  core: "Core",
  live: "Live",
  hlx: ".hlx import/export",
  floorArt: "Floor Art",
};

/** The member names each capability requires; Core and the symbol table are never optional. */
function requirements(capability: CatalogCapability): string[] {
  if (capability === "core") return [...CORE_MEMBERS];
  if (capability === "live") return [...CORE_MEMBERS, SYMBOL_MEMBER];
  if (capability === "hlx") return [SYMBOL_MEMBER, ...HLX_MEMBERS];
  return [...CORE_MEMBERS, SYMBOL_MEMBER];
}

/** Builds the readiness for one capability from the member set; independent of every other capability. */
function readinessFor(
  capability: CatalogCapability,
  present: ReadonlySet<string>,
  floorArtPictures: boolean,
): FeatureReadiness {
  const missing = requirements(capability).filter((name) => !present.has(name));
  if (capability === "floorArt" && !floorArtPictures) missing.push("bundled Floor art pictures");
  if (missing.length > 0) {
    return {
      capability,
      state: "incomplete",
      missing,
      reason: `${LABELS[capability]} is unavailable: missing ${missing.join(", ")}.`,
    };
  }
  return {
    capability,
    state: "available",
    missing: [],
    reason: `${LABELS[capability]} data is available.`,
  };
}

/** Derive all four readiness results for a snapshot; an optional omission never changes another result. */
export function deriveCatalogReadiness(input: CatalogReadinessInput): FeatureReadiness[] {
  if (!input.structurallyValid) {
    return (["core", "live", "hlx", "floorArt"] as const).map((capability) => ({
      capability,
      state: "invalid",
      missing: [],
      reason: "The managed catalog did not pass its integrity or schema check. Import or repair it again.",
    }));
  }
  const present = new Set(input.members);
  return (["core", "live", "hlx", "floorArt"] as const).map((capability) =>
    readinessFor(capability, present, input.floorArtPictures ?? true),
  );
}

/** Whether Core is usable; startup requires this capability. */
export function coreUsable(readiness: readonly FeatureReadiness[]): boolean {
  return readiness.some((item) => item.capability === "core" && item.state === "available");
}
