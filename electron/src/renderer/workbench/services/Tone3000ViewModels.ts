// TONE3000 tray view-model helpers: the choices, each tray item's state and the empty-state copy.

import type { Block } from "../../../shared/types/preset";
import type { LibraryState } from "../../../shared/types/library";
import type { Tone3000Deps } from "./Tone3000Service";

export interface ToneItem {
  state?: string;
  trial?: unknown;
  name?: string;
  icon?: string;
  kept?: boolean;
  slot?: number;
  gear?: string;
  text?: string;
}

export interface ToneChoice {
  dsp: number;
  id: string;
  name?: string;
  enabled?: boolean;
  pedal?: boolean;
  own?: number;
}

export interface ToneTray {
  tray?: ToneItem[];
  free_slots?: number[];
  choices?: ToneChoice[];
  tone?: { title?: string; profiles?: Array<{ id?: unknown; name?: string }>; profile?: number } | null;
  target?: { dsp: number; id: string } | null;
  trial?: unknown;
  none?: boolean;
  ask?: boolean;
  said?: string;
  busy?: boolean;
  replace?: unknown[];
  can_save?: boolean;
  can_retry?: boolean;
  bound?: boolean;
  text?: string;
  [key: string]: unknown;
}

/** Checks whether two values refer to the same value. */
export function same(
  a: { dsp?: number; id?: string } | null | undefined,
  b: { dsp?: number; id?: string } | null | undefined,
): boolean {
  return !!a && !!b && a.dsp === b.dsp && a.id === b.id;
}

/** Implements the `ownBlockOf` helper in the TONE3000 view models module. */
export function ownBlockOf(
  deps: Tone3000Deps,
  block: Block | null,
  choice: ToneChoice | null | undefined,
): Block | null {
  if (!block || block.slot !== 128) return block;
  const tray = deps.server.toneTray as ToneTray | null;
  const c = ((tray && tray.choices) || []).find((entry) => same(entry, block)) || choice;
  return c && Number.isInteger(c.own) && c.own !== 128 ? { ...block, slot: c.own } : block;
}

/** Returns the choice view. */
export function choiceView(deps: Tone3000Deps, choice: ToneChoice, tray: ToneTray): Record<string, unknown> {
  const block = ownBlockOf(
    deps,
    (deps.server.state?.blocks || []).find((entry) => same(entry, choice)) || null,
    choice,
  );
  const on = !!tray.target && same(choice, tray.target);
  const name = block ? deps.blockFacts.title(block) : choice.name || "NAM";
  return {
    dsp: choice.dsp,
    id: choice.id,
    on,
    enabled: choice.enabled !== false,
    pedal: !!choice.pedal,
    name,
    pictures: block ? deps.blockFacts.pictures(block) : deps.blockFacts.captureUrls({}),
    path: "Path " + (choice.dsp + 1),
    title: choice.pedal
      ? "NAM Pedal block: plays pedal versions only"
      : on
        ? "The preview plays on this block"
        : "Play the preview on " +
          name +
          ", Path " +
          (choice.dsp + 1) +
          (choice.enabled === false ? " (this block is off: switch it on to hear it)" : ""),
  };
}

/** Implements the `itemStatus` helper in the TONE3000 view models module. */
function itemStatus(item: ToneItem): { sub: string; tag: string; tagClass: string } {
  if (item.state === "getting") {
    return { sub: "downloading and fitting it to the Floor", tag: "Getting ready", tagClass: "wait" };
  }
  if (item.state === "failed") {
    return {
      sub: "did not get ready",
      tag: item.text || "Something went wrong. Pick it again on the site.",
      tagClass: "bad",
    };
  }
  if (item.state === "floor") {
    return {
      sub: "in your library",
      tag: "✓ Slot " + String(item.slot) + " · in the Captures drawer",
      tagClass: "ok",
    };
  }
  return { sub: item.kept ? "in your library" : "heard, not kept", tag: "", tagClass: "" };
}

/** Implements the `gearLabel` helper in the TONE3000 view models module. */
function gearLabel(item: ToneItem, library: LibraryState | null): string {
  if (!item.gear) return "";
  const gears = (library as (LibraryState & { gears?: Record<string, string> }) | null)?.gears;
  return String(gears && gears[item.gear] ? gears[item.gear] : item.gear);
}

/** Returns the item view. */
export function itemView(
  item: ToneItem,
  deps: Tone3000Deps,
): {
  name?: string;
  iconUrls: string[];
  state?: string;
  sub: string;
  tag: string;
  tagClass: string;
} {
  const status = itemStatus(item);
  const gear = gearLabel(item, deps.server.library);
  return {
    name: item.name,
    iconUrls: deps.blockFacts.captureUrls({ icon: item.icon }),
    state: item.state,
    sub: gear ? gear + " · " + status.sub : status.sub,
    tag: status.tag,
    tagClass: status.tagClass,
  };
}

/** Returns the tray empty text. */
export function trayEmptyText(t: ToneTray, aim: Block | null, deps: Tone3000Deps): string {
  return (
    "Pick a tone on the site. It shows here while it gets ready; then you can load it on the Floor. " +
    (t.ask || t.none
      ? ""
      : aim && !t.bound
        ? "It plays on " + deps.blockFacts.title(aim) + ", Path " + (aim.dsp + 1) + "."
        : t.bound === false
          ? "Select a NAM block in the chain first: the preview plays on it."
          : "")
  );
}
