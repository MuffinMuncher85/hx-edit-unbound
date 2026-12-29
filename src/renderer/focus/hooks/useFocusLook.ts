import { useMemo } from "react";
import { useFocus } from "../FocusContext";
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
  const isNam = (block: Block): boolean => !!(safeCatalog.nam && safeCatalog.nam.includes(block.model || ""));
  const namKinds = (): FocusNamKind[] => {
    const kinds = safeCatalog["nam_kinds"] as FocusNamKind[] | undefined;
    return kinds && kinds.length ? kinds : [{ name: "NAM", gears: [] }];
  };
  const namKind = (taken: { gear?: string } | null | undefined): string => {
    const kinds = namKinds();
    return (
      (kinds.find((kind) => kind.gears.includes((taken && taken.gear) || "")) || kinds[kinds.length - 1])?.name || "NAM"
    );
  };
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
  const kindOf = (block: Block): string | undefined => {
    const taken = capture(block);
    return taken && taken.name && "gear" in taken ? namKind(taken) : model(block).category;
  };
  const ownPictures = (block: Block): string[] => {
    const taken = capture(block);
    if (taken && taken.icon) {
      return ((safeCatalog.captures && safeCatalog.captures.pictures) || [])
        .map((url) => url.replace("{icon}", encodeURIComponent(taken.icon as string)))
        .concat(model(block).pictures || []);
    }
    return model(block).pictures || [];
  };
  const presetKey = (): string | null =>
    safeState.preset && Number.isInteger(safeState.preset.setlist) && Number.isInteger(safeState.preset.number)
      ? safeState.preset.setlist + ":" + safeState.preset.number
      : null;
  const keptLook = (): FocusPresetLook | null => {
    const key = presetKey();
    return (look && key && look.presets?.[key]) || null;
  };
  const presetLook = (): FocusPresetLook | null => {
    const kept = keptLook();
    return kept && safeState.preset && kept.name === (safeState.preset.name || "") ? kept : null;
  };
  const blockKey = (block: Block): string =>
    isNam(block) && Number.isInteger(block.slot) ? "slot:" + String(block.slot) : block.model || "";
  const ownLook = (block: Block): { scene?: string; picture?: string } => {
    const mine = presetLook();
    return (mine && mine.blocks?.[blockKey(block)]) || {};
  };
  const usable = (name: string | null | undefined): string | null =>
    name && safeCatalog.scenes && safeCatalog.scenes[name] ? name : null;
  const defaultScene = (block: Block): string | null | undefined => {
    const m = model(block);
    const assign = look?.assign;
    return look ? usable(assign?.category?.[m.key ?? ""]) || usable(assign?.default) || m.scene : m.scene;
  };
  const sceneOf = (block: Block): { name: string | null | undefined; from: string } => {
    const mine = presetLook();
    const whole = mine && usable(mine.scene);
    const under = whole || defaultScene(block);
    const own = usable(ownLook(block).scene);
    if (own && own !== under) return { name: own, from: "own" };
    return whole ? { name: whole, from: "preset" } : { name: under, from: "default" };
  };
  const givenPicture = (block: Block): string | null => {
    const id = ownLook(block).picture;
    const pictures = safeCatalog.pictures as Record<string, unknown> | undefined;
    return id && pictures && pictures[id] ? id : null;
  };
  const ownPictureId = (block: Block): string | null => {
    const taken = capture(block);
    return taken && taken.icon ? "capture:" + taken.icon : model(block).picture || null;
  };
  const pictures = (block: Block): string[] => {
    const given = givenPicture(block);
    if (!given) return ownPictures(block);
    const picturesMap = safeCatalog.pictures as Record<string, { urls?: string[] }> | undefined;
    return picturesMap?.[given]?.urls || ownPictures(block);
  };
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
  const current = (): Block | null => {
    if (!safeState.blocks || !safeState.blocks.length || !safeState.selected) return null;
    return (
      safeState.blocks.find((block) => block.dsp === safeState.selected?.dsp && block.id === safeState.selected?.id) ||
      null
    );
  };
  const controlsOf = (block: Block): ParamShape[] =>
    (model(block).params || []).filter((param) => !(isNam(block) && param.id === "Index"));
  const sceneThumb = (name: string | null | undefined): string => {
    const sc = name ? safeCatalog.scenes?.[name] : undefined;
    return sc ? (sc.small ? sc.small.picture || "" : (sc.pictures || [])[(sc.pictures || []).length - 1] || "") : "";
  };
  const presetRef = (): { setlist: number; number: number } => ({
    setlist: safeState.preset?.setlist ?? 0,
    number: safeState.preset?.number ?? 0,
  });
  const presetTitle = (): string =>
    String(safeState.preset?.number ?? 0).padStart(3, "0") + " " + (safeState.preset?.name || "");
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

export function useFocusLook(): FocusLook {
  const { catalog, state, look } = useFocus();
  return useMemo(() => createFocusLook(catalog, state, look), [catalog, state, look]);
}
