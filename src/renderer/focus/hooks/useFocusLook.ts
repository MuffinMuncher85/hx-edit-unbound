// React hook that memoizes the Focus view model: current block, gear, scene, and look data.

import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useFocusStore } from "../FocusContext";
import type { Block } from "../../../shared/types/preset";
import type { ParamShape } from "../../shared/controls/useParamDrag";
import type {
  FocusCapture,
  FocusCatalog,
  FocusLook,
  FocusLookState,
  FocusModel,
  FocusNamKind,
  FocusPresetLook,
  FocusPresetState,
} from "../models";

// All of Focus mode's read-only look helpers in one place. They are rebuilt when the server
// reading (catalog / state / look) changes, and never touch the DOM or a window global.
export function createFocusLook(
  catalog: FocusCatalog | null,
  state: FocusPresetState | null,
  look: FocusLookState | null,
): FocusLook {
  const safeCatalog: FocusCatalog = catalog || {};
  const safeState: FocusPresetState = state || { blocks: [] };
  /** Implements the `model` helper in the use focus look module. */
  const model = (block: Block): FocusModel =>
    safeCatalog.models?.[block.model || ""] || {
      name: block.model,
      category: "",
      key: "",
      tint: [152, 152, 152],
      pictures: [],
      scene: null,
      params: [],
    };
  /** Checks whether the value is a NAM block. */
  const isNam = (block: Block): boolean => !!(safeCatalog.nam && safeCatalog.nam.includes(block.model || ""));
  /** Implements the `namKinds` helper in the use focus look module. */
  const namKinds = (): FocusNamKind[] => {
    const kinds = safeCatalog["nam_kinds"] as FocusNamKind[] | undefined;
    return kinds && kinds.length ? kinds : [{ name: "NAM", gears: [] }];
  };
  /** Implements the `namKind` helper in the use focus look module. */
  const namKind = (taken: { gear?: string } | null | undefined): string => {
    const kinds = namKinds();
    return (
      (kinds.find((kind) => kind.gears.includes((taken && taken.gear) || "")) || kinds[kinds.length - 1])?.name || "NAM"
    );
  };
  /** Implements the `capture` helper in the use focus look module. */
  const capture = (block: Block): FocusCapture | null => {
    if (!isNam(block) || !Number.isInteger(block.slot)) return null;
    return (
      (safeState.captures || []).find((entry) => entry.slot === block.slot) || {
        slot: block.slot,
        name: "IR slot " + String(block.slot),
        icon: "",
      }
    );
  };
  /** Implements the `kindOf` helper in the use focus look module. */
  const kindOf = (block: Block): string | undefined => {
    const taken = capture(block);
    return taken && taken.name && "gear" in taken ? namKind(taken) : model(block).category;
  };
  /** Implements the `ownPictures` helper in the use focus look module. */
  const ownPictures = (block: Block): string[] => {
    const taken = capture(block);
    if (taken && taken.icon) {
      return ((safeCatalog.captures && safeCatalog.captures.pictures) || [])
        .map((url) => url.replace("{icon}", encodeURIComponent(taken.icon as string)))
        .concat(model(block).pictures || []);
    }
    return model(block).pictures || [];
  };
  /** Returns the preset key. */
  const presetKey = (): string | null =>
    safeState.preset && Number.isInteger(safeState.preset.setlist) && Number.isInteger(safeState.preset.number)
      ? safeState.preset.setlist + ":" + safeState.preset.number
      : null;
  /** Implements the `keptLook` helper in the use focus look module. */
  const keptLook = (): FocusPresetLook | null => {
    const key = presetKey();
    return (look && key && look.presets?.[key]) || null;
  };
  /** Implements the `presetLook` helper in the use focus look module. */
  const presetLook = (): FocusPresetLook | null => {
    const kept = keptLook();
    return kept && safeState.preset && kept.name === (safeState.preset.name || "") ? kept : null;
  };
  /** Returns the block key. */
  const blockKey = (block: Block): string =>
    isNam(block) && Number.isInteger(block.slot) ? "slot:" + String(block.slot) : block.model || "";
  /** Implements the `ownLook` helper in the use focus look module. */
  const ownLook = (block: Block): { scene?: string; picture?: string } => {
    const mine = presetLook();
    return (mine && mine.blocks?.[blockKey(block)]) || {};
  };
  /** Implements the `usable` helper in the use focus look module. */
  const usable = (name: string | null | undefined): string | null =>
    name && safeCatalog.scenes && safeCatalog.scenes[name] ? name : null;
  /** Implements the `defaultScene` helper in the use focus look module. */
  const defaultScene = (block: Block): string | null | undefined => {
    const m = model(block);
    const assign = look?.assign;
    return look ? usable(assign?.category?.[m.key ?? ""]) || usable(assign?.default) || m.scene : m.scene;
  };
  /** Implements the `sceneOf` helper in the use focus look module. */
  const sceneOf = (block: Block): { name: string | null | undefined; from: string } => {
    const mine = presetLook();
    const whole = mine && usable(mine.scene);
    const under = whole || defaultScene(block);
    const own = usable(ownLook(block).scene);
    if (own && own !== under) return { name: own, from: "own" };
    return whole ? { name: whole, from: "preset" } : { name: under, from: "default" };
  };
  /** Implements the `givenPicture` helper in the use focus look module. */
  const givenPicture = (block: Block): string | null => {
    const id = ownLook(block).picture;
    const pictures = safeCatalog.pictures as Record<string, unknown> | undefined;
    return id && pictures && pictures[id] ? id : null;
  };
  /** Implements the `ownPictureId` helper in the use focus look module. */
  const ownPictureId = (block: Block): string | null => {
    const taken = capture(block);
    return taken && taken.icon ? "capture:" + taken.icon : model(block).picture || null;
  };
  /** Implements the `pictures` helper in the use focus look module. */
  const pictures = (block: Block): string[] => {
    const given = givenPicture(block);
    if (!given) return ownPictures(block);
    const picturesMap = safeCatalog.pictures as Record<string, { urls?: string[] }> | undefined;
    return picturesMap?.[given]?.urls || ownPictures(block);
  };
  /** Implements the `ordered` helper in the use focus look module. */
  const ordered = (): Block[][] => {
    const groups: Block[][] = [];
    for (const dsp of [0, 1]) {
      const here = (safeState.blocks || []).filter((block) => block.dsp === dsp);
      const blocks = here.filter((block) => /^block/.test(block.id));
      const selected = safeState.selected && safeState.selected.dsp === dsp ? safeState.selected.id : "";
      if (!blocks.length && !selected && dsp === 1) continue;
      const parallel = blocks.some((block) => block.path === 1);
      const middle = blocks
        .concat(parallel ? here.filter((block) => block.id === "split" || block.id === "join") : [])
        .sort(
          (a, b) =>
            (a.position ?? 0) - (b.position ?? 0) ||
            (a.id === "split" ? -1 : b.id === "split" ? 1 : 0) ||
            (a.path ?? 0) - (b.path ?? 0),
        );
      /** Implements the `pick` operation. */
      const pick = (id: string): Block[] =>
        here.filter((block) => block.id === id && (id === "inputA" || id === "outputA" || id === selected));
      groups.push([
        ...pick("inputA"),
        ...pick("inputB"),
        ...middle,
        ...(parallel
          ? []
          : here.filter((block) => (block.id === "split" || block.id === "join") && block.id === selected)),
        ...pick("outputA"),
        ...pick("outputB"),
      ]);
    }
    return groups;
  };
  /** Implements the `current` helper in the use focus look module. */
  const current = (): Block | null => {
    if (!safeState.blocks || !safeState.blocks.length || !safeState.selected) return null;
    return (
      safeState.blocks.find((block) => block.dsp === safeState.selected?.dsp && block.id === safeState.selected?.id) ||
      null
    );
  };
  /** Implements the `controlsOf` helper in the use focus look module. */
  const controlsOf = (block: Block): ParamShape[] =>
    (model(block).params || []).filter((param) => !(isNam(block) && param.id === "Index"));
  /** Implements the `sceneThumb` helper in the use focus look module. */
  const sceneThumb = (name: string | null | undefined): string => {
    const sc = name ? safeCatalog.scenes?.[name] : undefined;
    return sc ? (sc.small ? sc.small.picture || "" : (sc.pictures || [])[(sc.pictures || []).length - 1] || "") : "";
  };
  /** Implements the `presetRef` helper in the use focus look module. */
  const presetRef = (): { setlist: number; number: number } => ({
    setlist: safeState.preset?.setlist ?? 0,
    number: safeState.preset?.number ?? 0,
  });
  /** Implements the `presetTitle` helper in the use focus look module. */
  const presetTitle = (): string =>
    String(safeState.preset?.number ?? 0).padStart(3, "0") + " " + (safeState.preset?.name || "");
  /** Implements the `defaultScenes` helper in the use focus look module. */
  const defaultScenes = (): Array<[string, string]> => [
    ...(look ? look.categories || [] : []),
    ["default", "Everything else"],
  ];
  return {
    model,
    isNam,
    namKinds,
    namKind,
    kindOf,
    capture,
    ownPictures,
    presetKey,
    keptLook,
    presetLook,
    blockKey,
    ownLook,
    usable,
    defaultScene,
    sceneOf,
    givenPicture,
    ownPictureId,
    pictures,
    ordered,
    current,
    controlsOf,
    sceneThumb,
    presetRef,
    presetTitle,
    defaultScenes,
  };
}

/** Provides the React hook state and behavior for focus look. */
export function useFocusLook(): FocusLook {
  const { catalog, state, look } = useFocusStore(
    useShallow((store) => ({ catalog: store.catalog, state: store.state, look: store.look })),
  );
  return useMemo(() => createFocusLook(catalog, state, look), [catalog, state, look]);
}
