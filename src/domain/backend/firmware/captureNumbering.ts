// Version compatibility and shared capture numbering rules. These rules are independent of where bytes are sent.

import type { StoreEntry } from "../../../shared/types/floorCapture";
import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type { NamBlockSymbol } from "../../../shared/types/floorFirmware";

/** Returns the versions a block can play according to the current firmware rule. */
export function versionsForBlock(block: NamBlockSymbol): readonly CaptureKind[] {
  switch (block) {
    case "HD2_AmpNAMLite":
      return ["original", "light16", "light14"];
    case "HD2_AmpNAMLite16":
      return ["light16", "light14"];
    case "HD2_AmpNAMLite14":
      return ["light14"];
    case "HD2_AmpNAMPedal":
      return ["pedal"];
    case "HD2_AmpNAMA2Full":
      return ["full"];
    default:
      return [];
  }
}

/** Whether a block may be given a capture of this version, before enforcing the current firmware's number rule. */
export function canBlockPlay(block: NamBlockSymbol, version: CaptureKind): boolean {
  return versionsForBlock(block).includes(version);
}

/** The stable number identity shared by Lite versions on newer firmware; Full always has its own identity. */
export function numberIdentity(assetId: string, version: CaptureKind, sharedLite: boolean): string {
  return sharedLite && version !== "full" ? `lite:${assetId}` : `version:${assetId}:${version}`;
}

/** Groups an asset's versions by the identity that should share one store number. */
export function sharedNumberGroups(assetId: string, versions: readonly CaptureKind[], sharedLite: boolean): string[][] {
  const groups = new Map<string, string[]>();
  for (const version of versions) {
    const key = numberIdentity(assetId, version, sharedLite);
    groups.set(key, [...(groups.get(key) ?? []), version]);
  }
  return [...groups.values()];
}

/** Finds the existing number a re-sent version must target instead of allocating a fresh one. */
export function existingNumberForResend(
  entries: readonly StoreEntry[],
  assetId: string,
  version: CaptureKind,
): number | undefined {
  return entries.find((entry) => entry.localAssetId === assetId && entry.kind === version)?.number;
}
