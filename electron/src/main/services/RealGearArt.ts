// Resolves the real-gear picture folder the player's "Show gear as" choice should show. The pure settings rules stay
// in the domain catalog module; this Main helper only adds the filesystem existence and picture checks.

import { readdirSync } from "node:fs";
import { join } from "node:path";

import { chosenGearArt, gearChoice, isRecord } from "../../domain/backend/catalog";

/** Counts the PNG pictures in a folder; unreadable folders and files count as zero. */
function pictureCount(folder: string): number {
  try {
    return readdirSync(folder).filter((name) => name.toLowerCase().endsWith(".png")).length;
  } catch {
    return 0;
  }
}

/** Returns the real-gear picture folder for a display choice, or null so the 3D/stock fallback applies. */
export function realGearArtFolder(settings: unknown, env: NodeJS.ProcessEnv, dataFolder: string): string | null {
  const choice = gearChoice(settings, env);
  if (choice !== "real-named" && choice !== "real-plain") return null;
  const chosen = chosenGearArt(settings, env);
  if (!chosen) return null;
  const record = isRecord(settings) ? settings : {};
  const variant = choice === "real-named" ? "named" : "plain";
  const folder = chosen.folder ?? (record.showGearAs === choice ? join(dataFolder, "art", "real-gear") : null);
  if (!folder) return null;
  const variantFolder = join(folder, variant);
  if (pictureCount(variantFolder) > 0) return variantFolder;
  return pictureCount(folder) > 0 ? folder : null;
}
