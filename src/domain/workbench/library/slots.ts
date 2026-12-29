// Pure Floor-slot rules: used slots, free ranges, preset users and capture versions.

export interface SlotCapture {
  slot?: number;
  name?: string;
  icon?: string;
  gear?: string;
  version?: string;
  here?: boolean;
  users?: unknown[];
  [key: string]: unknown;
}

export interface SlotRow {
  slot: number;
  name: string;
  kind: "capture" | "ir";
  icon?: string;
  gear?: string;
}

export interface SlotUser {
  setlist: unknown;
  preset: unknown;
  name: unknown;
}

export interface SlotUsage {
  setlist?: unknown;
  preset?: unknown;
  name?: unknown;
  slots?: number[];
}

/** Implements the `workbenchSlotRows` helper in the slots module. */
export function workbenchSlotRows(captures: unknown, irs: unknown, others: unknown): SlotRow[] {
  const rows = new Map<number, SlotRow>();
  for (const c of Array.isArray(irs) ? (irs as SlotCapture[]) : []) {
    if (c && Number.isInteger(c.slot) && (c.slot as number) >= 1 && (c.slot as number) <= 127) {
      rows.set(c.slot as number, { slot: c.slot as number, name: String(c.name || ""), kind: "ir" });
    }
  }
  for (const c of Array.isArray(others) ? (others as SlotCapture[]) : []) {
    if (c && Number.isInteger(c.slot) && (c.slot as number) >= 1 && (c.slot as number) <= 127) {
      rows.set(c.slot as number, {
        slot: c.slot as number,
        name: String(c.name || ""),
        kind: "capture",
        icon: "",
        gear: "",
      });
    }
  }
  for (const c of Array.isArray(captures) ? (captures as SlotCapture[]) : []) {
    if (c && Number.isInteger(c.slot) && (c.slot as number) >= 1 && (c.slot as number) <= 127) {
      rows.set(c.slot as number, {
        slot: c.slot as number,
        name: String(c.name || ""),
        kind: "capture",
        icon: c.icon || "",
        gear: c.gear || "",
      });
    }
  }
  return [...rows.values()].sort((a, b) => a.slot - b.slot);
}

/** Returns the workbench slot count. */
export function workbenchSlotCount(
  captures: unknown,
  irs: unknown,
  others: unknown,
): { captures: number; irs: number; used: number } {
  const rows = workbenchSlotRows(captures, irs, others);
  const caps = rows.filter((row) => row.kind === "capture").length;
  return { captures: caps, irs: rows.length - caps, used: rows.length };
}

/** Implements the `workbenchFreeRanges` helper in the slots module. */
export function workbenchFreeRanges(used: Iterable<number>, last = 127): [number, number][] {
  const taken = new Set(used);
  const ranges: [number, number][] = [];
  let from: number | null = null;
  for (let slot = 1; slot <= last + 1; slot++) {
    const free = slot <= last && !taken.has(slot);
    if (free && from === null) from = slot;
    if (!free && from !== null) {
      ranges.push([from, slot - 1]);
      from = null;
    }
  }
  return ranges;
}

/** Implements the `workbenchSlotUsers` helper in the slots module. */
export function workbenchSlotUsers(
  usage: unknown,
  slot: number,
  loaded: { setlist?: unknown; number?: unknown } | null | undefined,
): SlotUser[] {
  return (Array.isArray(usage) ? (usage as SlotUsage[]) : [])
    .filter(
      (u) =>
        u &&
        Array.isArray(u.slots) &&
        u.slots.includes(slot) &&
        !(loaded && u.setlist === loaded.setlist && u.preset === loaded.number),
    )
    .map((u) => ({ setlist: u.setlist, preset: u.preset, name: u.name }));
}

/** Implements the `workbenchLoadedUse` helper in the slots module. */
export function workbenchLoadedUse(
  usage: unknown,
  loaded: { setlist?: unknown; number?: unknown } | null | undefined,
): SlotUsage | null {
  return (
    (loaded &&
      (Array.isArray(usage) ? (usage as SlotUsage[]) : []).find(
        (u) => u && Array.isArray(u.slots) && u.setlist === loaded.setlist && u.preset === loaded.number,
      )) ||
    null
  );
}

/** Implements the `workbenchVersionPlace` helper in the slots module. */
export function workbenchVersionPlace(
  slots: unknown,
  usage: unknown,
  loaded: { setlist?: unknown; number?: unknown } | null | undefined,
  here: unknown,
): { slots: number[]; presets: number; removable: boolean; text: string } {
  const where = [
    ...new Set(
      (Array.isArray(slots) ? (slots as number[]) : []).filter((s) => Number.isInteger(s) && s >= 1 && s <= 127),
    ),
  ].sort((a, b) => a - b);
  if (!where.length) return { slots: [], presets: 0, removable: false, text: "Only on this PC" };
  const seen = new Set<string>();
  const blocks = new Set<number>([
    ...(Array.isArray(here) ? (here as number[]) : []),
    ...(workbenchLoadedUse(usage, loaded)?.slots || []),
  ]);
  for (const slot of where) {
    for (const u of workbenchSlotUsers(usage, slot, loaded)) seen.add(`${String(u.setlist)}:${String(u.preset)}`);
  }
  const presets = seen.size + (where.some((slot) => blocks.has(slot)) ? 1 : 0);
  return {
    slots: where,
    presets,
    removable: presets === 0,
    text: `On the Floor: ${where.length === 1 ? "slot " : "slots "}${where.join(", ")} · ${
      presets ? `${presets} ${presets === 1 ? "preset" : "presets"}` : "no presets"
    }`,
  };
}

/** Implements the `workbenchUnusedVersions` helper in the slots module. */
export function workbenchUnusedVersions(rows: unknown): SlotCapture[] {
  return (Array.isArray(rows) ? (rows as SlotCapture[]) : []).filter(
    (r) =>
      r &&
      typeof r.version === "string" &&
      r.version !== "original" &&
      !r.here &&
      !(Array.isArray(r.users) && r.users.length),
  );
}
