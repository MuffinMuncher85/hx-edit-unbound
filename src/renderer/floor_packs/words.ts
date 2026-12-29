// Formatting and wording shared by the Art packs tab and the Floor chip.

import type { FloorSide, SlotId } from "./types";

// ---- the words ---------------------------------------------------------------------------------------------------
export const CHOICES: ReadonlyArray<readonly [string, string]> = [
  ["helix-3d", "Helix names · 3D"],
  ["real-3d", "Real names · 3D"],
  ["real-named", "Real gear · with logos"],
  ["real-plain", "Real gear · plain"],
];
export const GEAR: Record<string, string> = {
  named: "Real gear · with logos",
  plain: "Real gear · plain",
  "3d": "3D renders",
};
export const PACKS: Record<string, readonly [string, string, string]> = {
  "real-named": ["Real gear · with logos", "270 photos of the real amps and pedals, brand names on", "ap-real"],
  "real-plain": ["Real gear · plain", "The same photos without logos", "ap-real"],
  "3d": ["3D renders", "Every Helix model. Fills in where a pack has no photo", "ap-r3d"],
  "capture-set": ["Gear art for captures", " amps, cabs and pedals to give your NAM captures", "ap-cap"],
  scenes: ["Scenes", "The backgrounds behind the gear", "ap-scn"],
};
// The table's sections (a row's "group"): what each pack's pictures are for. More capture packs later are rows of "captures".
export const GROUPS: Record<string, string> = {
  helix: "For Helix models",
  captures: "For your NAM captures",
  backgrounds: "Backgrounds",
};
export const MONTHS: string[] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// (a send's time, from what it writes: floor_send.send_minutes, rounded up to 5)
export function sendTime(min: number | null | undefined): string {
  return (min ? "About " + min + " min · " : "") + "HX Edit closes meanwhile";
}
/** Implements the `mb` helper in the words module. */
export function mb(bytes: number | null | undefined): number {
  return Math.round((bytes || 0) / 1e6);
}
/** Implements the `plural` helper in the words module. */
export function plural(n: number, one: string, many?: string): string {
  return n + " " + (n === 1 ? one : many || one + "s");
}
/** Implements the `list` operation. */
export function list(items: readonly SlotId[]): string {
  return items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
}
/** Implements the `slotWords` helper in the words module. */
export function slotWords(slots: readonly SlotId[]): string {
  return (
    (slots.length === 1 ? "Slot " : "Slots ") +
    list(slots.length > 6 ? slots.slice(0, 6).concat([slots.length - 6 + " more"]) : slots)
  );
}
/** Implements the `when` helper in the words module. */
export function when(at: number | string | null | undefined): string {
  // a reading's time (seconds) or a send's ("2026-12-02T20:15:00"): "today at 14:02" / "2 Dec at 14:02"
  const d = typeof at === "number" ? new Date(at * 1000) : at ? new Date(String(at)) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const now = new Date(),
    hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  const today = d.toDateString() === now.toDateString();
  return (today ? "today" : d.getDate() + " " + MONTHS[d.getMonth()]) + " at " + hm;
}
/** Implements the `day` helper in the words module. */
export function day(at: number | string | null | undefined): string {
  const w = when(at);
  return w.replace(/ at .*$/, "");
}

// Where the Floor column's facts come from, in a few words (its head, and the end of the calm sentence)
export function provenance(f: FloorSide | null | undefined): string {
  if (!f) return "";
  if (f.source === "read" && f.read_at)
    return (
      (f.fresh ? "read from the Floor " : "last read from the Floor ") +
      when(f.read_at) +
      (f.fresh ? "" : ", before this start")
    );
  if (f.source === "record" && f.from_floor)
    return "as last read from the Floor" + (f.sent_read_at ? " " + when(f.sent_read_at) : "");
  if (f.source === "record") return "as last sent from this PC" + (f.sent_at ? " on " + day(f.sent_at) : "");
  if (f.source === "unknown") return "pictures found, sender unknown";
  return "";
}
/** Implements the `goesWords` helper in the words module. */
export function goesWords(sl: readonly SlotId[]): string {
  return (
    (sl.length === 1 ? "slot " + sl[0] + "’s picture goes" : plural(sl.length, "capture") + "’ pictures go") +
    " to the Floor when you close HX Edit"
  );
}
