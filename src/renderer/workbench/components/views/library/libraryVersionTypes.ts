// Shared context and facts types for the library detail's Versions panel.

import type {
  LibraryCaptureRow,
  LibraryFloorStatus,
  LibraryListenStatus,
  LibraryVersionInfo,
  LibraryVersionPlace,
  LibraryVersionsData,
} from "./libraryTypes";

export interface VersionContext {
  row: LibraryCaptureRow;
  data: LibraryVersionsData;
  fs: LibraryFloorStatus;
  connected: boolean;
  busy: boolean;
  source: string | null;
  listening: LibraryListenStatus | null;
  onBlock: string | null;
  plays: string;
  loadedPreset: { setlist: number; number: number } | null;
  blockSlots: number[];
}

export interface VersionFacts {
  info: LibraryVersionInfo;
  reason: string;
  verdict: string;
  place: LibraryVersionPlace;
  active: boolean;
  showHear: boolean;
  showUse: boolean;
  meta: string;
}

export type AskVersion = (doing: string, key: string) => void;
