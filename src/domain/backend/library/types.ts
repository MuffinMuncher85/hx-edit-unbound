// DTOs for the persistent NAM library. Entries are loose JSON records on disk, so the catalog
// keeps an index signature while the presentation rows stay typed.

import type { UnknownRecord } from '../catalog/catalogRecord';
import type { InstrumentName, VersionKey } from './constants';

export type { UnknownRecord };

export interface VersionRecord extends UnknownRecord {
  added?: string;
  size?: number;
  converter?: string;
  error?: number;
  payload?: string;
  quality?: string;
}

export interface CatalogEntry extends UnknownRecord {
  added?: string;
  name?: string;
  irName?: string;
  gear?: string;
  source?: string;
  format?: string;
  original?: string;
  instrument?: string;
  icon?: string;
  sourceGear?: string;
  gearOverride?: string;
  defaultVersion?: string;
  versions?: Record<string, unknown>;
}

export interface VersionRow {
  key: VersionKey;
  label: string;
  block: string;
  quality: string;
  error: unknown;
}

export interface LibraryRow {
  id: string;
  name: string;
  gear: string;
  gearLabel: string;
  aliases: string[];
  added: string;
  source: string;
  irSlots: number[];
  versionSlots: Record<string, number[]>;
  slotState: string;
  rememberedSlots: number[];
  canTrain: boolean;
  pendingSlots: number[];
  icon: string;
  iconChosen: boolean;
  iconAuto: string;
  instrument: InstrumentName;
  instrumentChosen: boolean;
  versions: VersionRow[];
  defaultVersion: string;
}

export type SlotState = 'verified' | 'refreshing' | 'unverified' | 'partial';

export interface SlotInventory {
  generation: number;
  state: SlotState;
  entries: Array<[number, string]>;
  remembered: Set<number>;
}

export type ViewLayout = 'list' | 'grid';
export type ViewSortKey = 'name' | 'gear' | 'instrument' | 'irSlots' | 'added';

export interface LibraryViewState {
  selected: string | null;
  query: string;
  filter: string;
  instrument: string;
  layout: ViewLayout;
  sortKey: ViewSortKey;
  sortDirection: number;
  revision: number;
}

export interface LibraryRuntime {
  slotInventory: SlotInventory;
  payloadIndex: Map<string, Set<string>>;
  pendingSlots: Map<number, string>;
}

export interface EntryDecoration {
  originalAvailable?: boolean;
  payloads?: ReadonlySet<string>;
  versionPayloads?: ReadonlyMap<string, { identity: string; key: VersionKey }>;
  slotInventory?: SlotInventory;
  pendingSlots?: ReadonlyMap<number, string>;
}

export interface IconResolver {
  iconFor(entry: CatalogEntry): string;
  iconAuto(name: string, gear: string | null): string;
  iconChosen(entry: CatalogEntry, icon: string): boolean;
}
