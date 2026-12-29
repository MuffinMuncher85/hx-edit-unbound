// The Art packs result: the pack table built from the page state and the view's return value.

import { floorCell, pcCell } from "./cells";
import { sheetView } from "./connection";
import type { ArtLocal, CardModel, ChoiceView, FloorSide, FloorState, PacksView, PackRow, ViewRow } from "./types";
import { GROUPS, PACKS, provenance } from "./words";

export interface PacksResultInput {
  rows: PackRow[];
  f: FloorSide;
  canSend: boolean;
  capReady: boolean;
  canRead: boolean;
  local: ArtLocal;
  state: FloorState;
  card: CardModel;
  choiceView: ChoiceView;
  downloading: boolean;
}

/** Returns the packs result. */
export function packsResult(input: PacksResultInput): PacksView {
  const floorHead = provenance(input.f);
  const tableRows: ViewRow[] = input.rows.map((row) => {
    const [title, words, thumb] = PACKS[row.id] || [row.id, "", "ap-r3d"];
    const blurb = row.id === "capture-set" ? (row.count || 108) + words : words;
    const tag =
      row.kind === "gear" && row.in_use
        ? row.pc && row.pc.state === "not-downloaded"
          ? "In use · not downloaded"
          : "In use"
        : "";
    return {
      id: row.id,
      group: GROUPS[row.group || ""] || "",
      title,
      blurb,
      thumb,
      tag,
      pc: pcCell(row),
      floor: floorCell(row, input.f, { canSend: input.canSend, capReady: input.capReady }),
    };
  });
  return {
    card: input.card,
    choice: input.choiceView,
    rows: tableRows,
    floorHead,
    foot: "Real gear comes from HX Unbound Art, Gear art for captures from HX Edit Unbound. Nothing downloads until you ask.",
    check: { do: "check", label: "Check the Floor again", disabled: !input.canRead },
    sheet: input.local.sheet ? sheetView(input.state) : null,
    busy: input.downloading,
  };
}
