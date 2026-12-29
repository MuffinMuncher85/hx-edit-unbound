// Small hashing, date and cleanup helpers shared by the library's catalog mutations.

import { createHash } from "node:crypto";
import { unlinkSync } from "node:fs";

export function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function localDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function unlinkQuiet(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Already gone is the normal case for the temporary writes this cleans up.
  }
}
