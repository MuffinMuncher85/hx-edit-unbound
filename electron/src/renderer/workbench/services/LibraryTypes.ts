// View-model and drag types shared by the library service and its row/slot/view builders.

import type { SlotRow } from "../../../domain/workbench/library/slots";
import type { Block } from "../../../shared/types/preset";

export interface LibraryRow {
  id?: string;
  slot?: number;
  name?: string;
  gear?: string;
  instrument?: string;
  gearLabel?: string;
  added?: string;
  irSlots?: number[];
  [key: string]: unknown;
}

export interface LibrarySlotFact extends SlotRow {
  users?: unknown[];
  here?: boolean;
  libRow?: LibraryRow | null;
  version?: string | null;
}

export interface LibraryKind {
  tile?: string;
  drag?: string;
  tint?: number[];
  select?: string;
  model(): string;
  fits(block: Block): boolean;
  swap(block: Block, item: unknown): void;
  add(place: { dsp: number; lane: number; place: number }, item: unknown): void;
}

export interface LibraryDragTarget {
  kind: "tile" | "slot";
  dsp: number;
  id?: string;
  lane?: number;
  place?: number;
}
