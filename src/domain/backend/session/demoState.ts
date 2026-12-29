// The in-memory demo preset and its default parameter values (demo_session.demo_state/_defaults).

import type { DemoPresetState, ParamValue, SessionBlock, SessionCatalog } from "./types";

/** Implements the `defaultValues` helper in the demo state module. */
export function defaultValues(
  model: { params?: { id?: string; default?: ParamValue }[] } | undefined,
): Record<string, ParamValue> {
  const values: Record<string, ParamValue> = {};
  for (const param of model?.params ?? []) {
    if (!param.id) continue;
    values[param.id] = param.default ?? 0;
  }
  return values;
}

/** Implements the `modelFor` helper in the demo state module. */
export function modelFor(catalog: SessionCatalog, preferred: string, kind: string): string | null {
  const models = catalog.models ?? {};
  if (preferred in models) return preferred;
  const found = Object.entries(models).find(([, model]) => model.key === kind);
  return found ? found[0] : null;
}

/** Implements the `endpointBlocks` helper in the demo state module. */
function endpointBlocks(catalog: SessionCatalog): SessionBlock[] {
  const models = catalog.models ?? {};
  const blocks: SessionBlock[] = [];
  if ("HD2_In" in models) {
    blocks.push({ dsp: 0, id: "inputA", model: "HD2_In", position: 0, path: 0, enabled: true, input: 0 });
  }
  if ("HD2_Out" in models) {
    blocks.push({ dsp: 0, id: "outputA", model: "HD2_Out", position: 9, path: 0, enabled: true, output: 0 });
  }
  return blocks;
}

/** Implements the `chainBlocks` helper in the demo state module. */
function chainBlocks(catalog: SessionCatalog, preferredAmp: string): SessionBlock[] {
  const amp = modelFor(catalog, preferredAmp, "amp");
  if (!amp) throw new Error("The HX Edit catalog has no amp model to build the demo preset.");
  const choices: (string | null)[] = [
    amp,
    modelFor(catalog, "HD2_Cab1x12USDeluxe", "cab"),
    modelFor(catalog, "HD2_DelaySimpleDelay", "delay"),
    modelFor(catalog, "HD2_ReverbPlate", "reverb"),
  ];
  const blocks: SessionBlock[] = [];
  for (const symbol of choices) {
    if (!symbol) continue;
    blocks.push({
      dsp: 0,
      id: `block${blocks.length}`,
      model: symbol,
      position: blocks.length,
      path: 0,
      enabled: true,
    });
  }
  return blocks;
}

/** Implements the `insertEndpoints` helper in the demo state module. */
function insertEndpoints(blocks: SessionBlock[], catalog: SessionCatalog): SessionBlock[] {
  const endpoints = endpointBlocks(catalog);
  const input = endpoints.find((block) => block.id === "inputA");
  const output = endpoints.find((block) => block.id === "outputA");
  return [...(input ? [input] : []), ...blocks, ...(output ? [output] : [])];
}

/** Returns the demo state. */
export function demoState(catalog: SessionCatalog, presetNumber = 0): DemoPresetState {
  const preferredAmp = presetNumber === 1 ? "HD2_AmpGermanMahadeva" : "HD2_AmpUSDeluxeVib";
  const blocks = insertEndpoints(chainBlocks(catalog, preferredAmp), catalog);
  const selected = blocks.find((block) => block.id.startsWith("block"));
  if (!selected) throw new Error("The HX Edit catalog has no amp model to build the demo preset.");
  const values = defaultValues(catalog.models?.[selected.model]);
  const presetNames = ["US Deluxe - Offline Demo", "German Lead - Offline Demo"];
  return {
    blocks,
    selected: { dsp: 0, id: selected.id },
    values,
    preset: { setlist: 0, number: presetNumber, name: presetNames[presetNumber] ?? presetNames[0] ?? "" },
    presets: [...presetNames],
    snapshots: ["Clean", "Edge", "Lead", "Ambient"],
    snapshot: 0,
    tempo: 112.0,
    topology: ["A", "A"],
    captures: [],
    irs: [],
    versionCaptures: [],
    undoAt: 0,
    redo: false,
  };
}

/** Implements the `modelDefaults` helper in the demo state module. */
function modelDefaults(catalog: SessionCatalog, symbol: string): Record<string, ParamValue> {
  return defaultValues(catalog.models?.[symbol]);
}

export { modelDefaults };
