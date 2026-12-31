// The app menu model: the layout choices and the debug display options.

import { WORKBENCH_LAYOUTS } from "../../../domain/workbench";
import { LAYOUT_NAMES } from "./LayoutViewAssets";
import type { LayoutViewDeps } from "./LayoutViewTypes";
import { modeWord } from "./LayoutViewWords";
import { namePreferenceService } from "./NamePreferenceService";

/** Builds the app menu. */
export function buildAppMenu(
  deps: LayoutViewDeps,
  layout: string,
  thumb: (kind: string) => string,
): Record<string, unknown> {
  const layouts = (
    [
      ["workbench", "A rail of tools, a big chain, knobs underneath.", "Default"],
      [
        "classicplus",
        "HX Edit’s own arrangement in the new look: lists on the left, the model list and sliders below.",
        "",
      ],
      ["stage", "Your gear standing on its scene, as Focus Mode shows it, with the controls docked below.", ""],
      ["classic", "HX Edit exactly as Line 6 made it.", ""],
    ] as Array<[string, string, string]>
  ).map(([name, words, tag]) => ({
    name,
    label: LAYOUT_NAMES[name],
    words,
    tag,
    ready: name === "classic" || WORKBENCH_LAYOUTS[name]?.built === true,
    on: name === layout,
    thumb: thumb(name),
  }));
  return {
    layouts,
    menuRow: !!deps.server.options.menuRow,
    menuBar: !!deps.server.options.menuBar,
    realNames: namePreferenceService.effective(deps.server.options) === "real",
    checkLabel: modeWord(deps, "Check Floor slots", "Check Demo slots"),
  };
}
