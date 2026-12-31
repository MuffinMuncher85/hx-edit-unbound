// The rail model: its classic+ and standard rows of preset, capture, IR, TONE3000, look, Levels and library buttons.

import { workbenchRailOn } from "../../../domain/workbench";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import { RAIL_ICON } from "./LayoutViewAssets";
import type { DrawerKind, LayoutViewDeps } from "./LayoutViewTypes";

export interface RailState {
  layout: string;
  view: WorkbenchViewState;
  toolPopped: boolean;
  drawers: Record<string, DrawerKind>;
}

/** Returns the Editor return target for a Classic+ tool pane, without touching the preset or its selection. */
export function classicEditorReturn(view: { layout?: string; full?: string; half?: string } | null): string | null {
  if (view?.layout !== "classicplus") return null;
  return view.full || view.half || null;
}

/** Implements the `railButton` helper in the layout view rail models module. */
function railButton(
  state: RailState,
  name: string,
  words: string,
  icon: string,
  cls: string,
  title: string,
): Record<string, unknown> {
  const { layout, view, toolPopped } = state;
  const on = workbenchRailOn(view, name, layout);
  const out = name === "tone" && toolPopped;
  return {
    name,
    words,
    icon: RAIL_ICON[icon] || "",
    cls: [cls, on ? "on" : "", out ? "out" : ""].join(" ").trim(),
    title: out ? "TONE3000 is in its own window. Click to bring it back here, with what you heard." : title,
    on: !!on,
  };
}

/** Implements the `classicRail` helper in the layout view rail models module. */
function classicRail(deps: LayoutViewDeps, state: RailState): Record<string, unknown> {
  const { drawers } = state;
  return {
    ariaLabel: "Lists",
    hidden: false,
    items: [
      railButton(state, "presets", "Presets", "presets", "", "The setlist’s presets"),
      railButton(state, "captures", "Captures", "capture", "", drawers.captures?.hint || ""),
      railButton(state, "irs", "IRs", "ir", "", drawers.irs?.hint || ""),
    ],
    tools: [
      railButton(state, "tone", "TONE3000", "cloud", "plain", "Find captures on TONE3000"),
      railButton(state, "look", "Floor look", "floor", "", "Floor look: in place of the Edit area"),
      ...(deps.server.options.level
        ? [railButton(state, "level", "Levels", "level", "", "Levels: in place of the Edit area")]
        : []),
      railButton(state, "library", "Library", "library", "", "The NAM library: every capture you have"),
    ],
  };
}

/** Implements the `standardRail` helper in the layout view rail models module. */
function standardRail(deps: LayoutViewDeps, state: RailState): Record<string, unknown> {
  const { drawers } = state;
  return {
    ariaLabel: "Library",
    hidden: true,
    tools: null,
    items: [
      railButton(state, "presets", "Presets", "presets", "", "The setlist’s presets, beside the chain"),
      railButton(state, "captures", "Captures", "capture", "", drawers.captures?.hint || ""),
      railButton(state, "irs", "IRs", "ir", "", drawers.irs?.hint || ""),
      { sep: true },
      railButton(state, "tone", "TONE3000", "cloud", "", "Find captures on TONE3000 (the whole work area)"),
      { sep: true },
      railButton(state, "look", "Floor look", "floor", "un", "Floor look: under the chain"),
      ...(deps.server.options.level
        ? [railButton(state, "level", "Levels", "level", "un", "Levels: under the chain")]
        : []),
      railButton(
        state,
        "library",
        "Library",
        "library",
        "un",
        "The NAM library: every capture you have (the whole work area)",
      ),
    ],
  };
}

/** Builds the rail model. */
export function buildRailModel(deps: LayoutViewDeps, state: RailState): Record<string, unknown> {
  if (state.layout === "classicplus") return classicRail(deps, state);
  return standardRail(deps, state);
}
