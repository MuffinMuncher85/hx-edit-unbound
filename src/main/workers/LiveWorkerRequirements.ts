// Narrow precondition checks shared by the live worker's request dispatcher and hardware startup.

import type { LiveSessionService } from "../../domain/backend/live";
import type { LiveLibraryService } from "../services/LiveLibraryService";

/** Require an open live session. */
export function requireSession(session: LiveSessionService | null): LiveSessionService {
  if (session === null) throw new Error("The live session is not open.");
  return session;
}

/** Require an editable live session. */
export function requireEditable(session: LiveSessionService | null): LiveSessionService {
  return requireSession(session);
}

/** Require an open live library. */
export function requireLibrary(library: LiveLibraryService | null): LiveLibraryService {
  if (library === null) throw new Error("The live library is not open.");
  return library;
}

/** Reject an `.hlx` command when the managed snapshot lacks the optional compatibility metadata. */
export function requireHlx(available: boolean): void {
  if (available) return;
  throw new Error(
    ".hlx import/export is unavailable because its compatibility data was not imported. " +
      "Import or repair the catalog with a complete HX Edit 3.82 resource folder, then restart.",
  );
}
