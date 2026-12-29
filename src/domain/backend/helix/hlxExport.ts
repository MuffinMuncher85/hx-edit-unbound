// .hlx preset export: an edit-buffer blob becomes HX Edit's symbolic L6Preset JSON document.

import { PyFloat, serializePythonJson } from "./hlxJson";
import { Catalog } from "./hlxModels";
import { HELIX_FLOOR_DEVICE } from "./hlxShared";
import { HlxPreset, decodePreset, type Slot } from "./hlxPreset";
import { isRecord } from "./wireMsgpack";

const textEncoder = new TextEncoder();

/** Implements the `blockNode` helper in the HLX export module. */
function blockNode(
  slot: Slot,
  model: number,
  values: number[],
  catalog: Catalog,
  skipped: string[],
): Record<string, unknown> | null {
  const symbol = catalog.symbol(model);
  if (!symbol) {
    skipped.push(`model ${model}: no symbol in the catalog`);
    return null;
  }
  const block: Record<string, unknown> = {
    "@model": symbol.model ?? symbol.symbol,
    "@enabled": Boolean(slot.enabled()),
    "@slot": slot.index,
  };
  if (symbol.symbol.endsWith("Stereo")) block["@stereo"] = true;
  const unnamed: number[] = [];
  values.forEach((value, index) => {
    const param = catalog.param(model, index);
    if (!param) {
      unnamed.push(value);
      return;
    }
    block[param.id] = param.kind === "bool" ? value >= 0.5 : new PyFloat(value);
  });
  if (unnamed.length > 0) {
    skipped.push(`${symbol.symbol}: ${unnamed.length} value(s) the catalog does not name, kept as @unnamed`);
    block["@unnamed"] = unnamed.map((value) => new PyFloat(value));
  }
  return block;
}

/** Implements the `endpoint` helper in the HLX export module. */
function endpoint(pathNumber: number, input: boolean): Record<string, unknown> {
  return {
    "@model": input ? `HD2_AppDSPFlow${pathNumber + 1}Input` : "HD2_AppDSPFlowOutput",
  };
}

/** Implements the `junctionNode` helper in the HLX export module. */
function junctionNode(
  catalog: Catalog,
  preset: HlxPreset,
  pathNumber: number,
  position: number,
  fallback: string,
): Record<string, unknown> {
  const number = preset.junctionModel(position);
  const symbol = number !== null ? catalog.symbol(number) : null;
  const attach = preset.attachOf(position);
  const located = attach !== null ? preset.positionOf(pathNumber, attach) : null;
  return {
    "@model": symbol ? symbol.symbol : fallback,
    "@attach": preset.localAttachOf(position) ?? 0,
    "@position": located ? located[1] : 0,
  };
}

/** Exports the HLX. */
export function exportHlx(blob: Uint8Array, name: string, catalog: Catalog): Uint8Array {
  const preset = decodePreset(blob, false);
  const title = name || "HX Edit Unbound preset";
  const dspMaps: Record<string, unknown>[] = [{}];
  const nextBlock = [0];
  const nextCab = [0];
  const slotNodes = new Map<number, [number, string]>();
  const skipped: string[] = [];
  let pathNumber = 0;
  let opened = false;
  for (const slot of preset.slots) {
    if (slot.kind === 0) {
      pathNumber = opened ? advancePath(dspMaps, nextBlock, nextCab, pathNumber) : pathNumber;
      opened = true;
      continue;
    }
    if ((slot.kind !== 6 && slot.kind !== 7) || slot.modelId() === null) continue;
    if (pathNumber >= dspMaps.length) continue;
    const before = nextBlock[pathNumber] ?? 0;
    const node = blockNode(slot, slot.modelId()!, slot.values(), catalog, skipped);
    if (node) {
      const key = `block${before}`;
      dspMaps[pathNumber]![key] = node;
      nextBlock[pathNumber] = before + 1;
      slotNodes.set(slot.index, [pathNumber, key]);
    }
    const paired = slot.pairedId();
    if (paired === null) continue;
    const cabKey = `cab${nextCab[pathNumber] ?? 0}`;
    const ampKey = `block${(nextBlock[pathNumber] ?? 0) - 1}`;
    const amp = dspMaps[pathNumber]![ampKey];
    if (isRecord(amp)) amp["@cab"] = cabKey;
    const cab = blockNode(slot, paired, slot.pairedValues(), catalog, skipped);
    if (cab) dspMaps[pathNumber]![cabKey] = cab;
    nextCab[pathNumber] = (nextCab[pathNumber] ?? 0) + 1;
  }
  addTopology(preset, dspMaps, catalog);
  locateBlocks(preset, dspMaps);
  const tone: Record<string, unknown> = {};
  dspMaps.forEach((dsp, number) => {
    tone[`dsp${number}`] = dsp;
  });
  addSnapshots(preset, tone, slotNodes);
  const tempo = preset.tempo();
  if (tempo !== null) tone["global"] = { "@tempo": new PyFloat(tempo) };
  const document = {
    schema: "L6Preset",
    version: 6,
    data: {
      device: HELIX_FLOOR_DEVICE,
      device_version: 0,
      meta: { name: title },
      tone,
    },
  };
  return textEncoder.encode(serializePythonJson(document) + "\n");
}

/** Returns the advance path. */
function advancePath(
  dspMaps: Record<string, unknown>[],
  nextBlock: number[],
  nextCab: number[],
  pathNumber: number,
): number {
  dspMaps.push({});
  nextBlock.push(0);
  nextCab.push(0);
  return pathNumber + 1;
}

/** Adds the topology. */
function addTopology(preset: HlxPreset, dspMaps: Record<string, unknown>[], catalog: Catalog): void {
  preset.paths.forEach((path, number) => {
    const dsp = dspMaps[number];
    if (!dsp) return;
    if (path.input !== null) dsp["inputA"] = endpoint(number, true);
    if (path.output !== null) dsp["outputA"] = endpoint(number, false);
    if (path.split === null || path.join === null) return;
    dsp["split"] = junctionNode(catalog, preset, number, path.split, "HD2_AppDSPFlowSplitY");
    dsp["join"] = junctionNode(catalog, preset, number, path.join, "HD2_AppDSPFlowJoin");
    dsp["inputB"] = endpoint(number, true);
    dsp["outputB"] = endpoint(number, false);
  });
}

/** Implements the `locateBlocks` helper in the HLX export module. */
function locateBlocks(preset: HlxPreset, dspMaps: Record<string, unknown>[]): void {
  dspMaps.forEach((dsp, number) => {
    for (const key of Object.keys(dsp)) {
      if (!key.startsWith("block")) continue;
      const node = dsp[key];
      if (!isRecord(node)) continue;
      const slot = node["@slot"];
      const located = typeof slot === "number" ? preset.positionOf(number, slot) : null;
      if (!located) continue;
      node["@path"] = located[0];
      node["@position"] = located[1];
    }
  });
}

/** Adds the snapshots. */
function addSnapshots(
  preset: HlxPreset,
  tone: Record<string, unknown>,
  slotNodes: Map<number, [number, string]>,
): void {
  const dspCount = Math.max(preset.paths.length, 1);
  preset.snapshots().forEach((snapshot, index) => {
    const byDsp: Record<string, unknown>[] = Array.from({ length: dspCount }, () => ({}) as Record<string, unknown>);
    for (const [slotIndex, target] of slotNodes) {
      const state = slotIndex < snapshot.enabled.length ? snapshot.enabled[slotIndex] : null;
      if (state === null || state === undefined) continue;
      const states = byDsp[target[0]];
      if (states) states[target[1]] = state;
    }
    preset.paths.forEach((path, dspNumber) => {
      if (path.split === null || !preset.junctionSwitchable(path.split)) return;
      const state = path.split < snapshot.enabled.length ? snapshot.enabled[path.split] : null;
      if (state === null || state === undefined) return;
      const states = byDsp[dspNumber];
      if (states) states["split"] = state;
    });
    const blocks: Record<string, unknown> = {};
    byDsp.forEach((states, number) => {
      blocks[`dsp${number}`] = states;
    });
    tone[`snapshot${index}`] = {
      "@name": snapshot.name,
      "@valid": snapshot.valid,
      "@custom_name": snapshot.named,
      "@tempo": new PyFloat(snapshot.tempo ?? 120.0),
      "@ledcolor": 0,
      "@pedalstate": 0,
      blocks,
    };
  });
}
