import { BlockFactsService } from "../../../src/renderer/workbench/services/BlockFactsService";
import { emptySnapshot, type ServerSnapshot } from "../../../src/renderer/workbench/services/ServerSnapshotStore";
import type { Catalog } from "../../../src/shared/types/catalog";
import type { Block, PresetState } from "../../../src/shared/types/preset";

export const viewCatalog = {
  models: {
    amp: {
      name: "US Double Nrm",
      category: "Amp",
      key: "amp",
      tint: [11, 22, 33],
      pictures: ["/assets/amp.png"],
      stereo: true,
      params: [{ id: "Drive", name: "Drive", format: "%.1f" }],
    },
    nam: { name: "NAM", category: "Amp", key: "amp", pictures: ["/assets/nam.png"], bypass: true },
    HD2_ImpulseResponse1024: { name: "IR", category: "IR", key: "ir", pictures: ["/assets/ir.png"] },
    HD2_AppDSPFlowSplitY: {
      name: "Split Y",
      category: "Routing",
      key: "split",
      params: [{ id: "BalanceA", name: "A" }, { id: "BalanceB", name: "B" }],
    },
    delay: { name: "Simple Delay", category: "Delay", key: "delay", pictures: ["/assets/delay.png"] },
    plain: { name: "Plain", category: "Plain", key: "plain", picture: "picB" },
  },
  nam: ["nam"],
  nam_kinds: [
    { name: "NAM Amp", gears: ["amp"] },
    { name: "NAM Pedal", gears: ["pedal"] },
  ],
  captures: { pictures: ["https://pics.example/{icon}.png"] },
  loads: { amp: 20, nam: 35, delay: 12 },
  loadsStereo: { amp: 30 },
  inputs: ["Guitar", "Mic"],
  outputs: ["Left", "Right", "Both"],
  lists: [
    {
      name: "Amp",
      tint: [1, 2, 3],
      folders: [
        { name: "Mono", models: ["amp", "plain"] },
        { name: "Stereo", models: ["amp", "delay"] },
      ],
    },
    { name: "Delay", folders: [{ name: "Mono", models: ["delay"] }] },
  ],
  scenes: {
    studio: { name: "Studio", pictures: ["studio-1", "studio-2"], small: { picture: "studio-small" }, focus: [] },
    stage: { name: "Stage", pictures: ["stage-1"] },
    empty: { name: "Empty" },
  },
  pictures: {
    picA: { name: "Picture A", urls: ["/pic/a"], group: "Amp" },
    picB: { name: "Picture B", urls: ["/pic/b"], group: "Delay" },
    picC: { name: "Picture C", urls: [], group: "Other" },
  },
} as unknown as Catalog;

export interface ViewSnapshotOverrides {
  blocks?: Block[];
  selected?: { dsp: number; id: string } | null;
  captures?: unknown[];
  irs?: unknown[];
  topology?: unknown[];
  preset?: { setlist: number; number: number; name?: string } | null;
  snapshots?: string[];
  snapshot?: number;
  look?: Record<string, unknown> | null;
  library?: unknown;
  floor?: unknown;
  options?: Record<string, unknown>;
  dsp?: Record<string, unknown> | null;
  dspCosts?: Record<string, number>;
  toneTray?: unknown;
  otherCaptures?: unknown[];
  versionCaptures?: unknown[];
}

export function viewServer(overrides: ViewSnapshotOverrides = {}): ServerSnapshot {
  const server = emptySnapshot(true);
  server.catalog = JSON.parse(JSON.stringify(viewCatalog)) as Catalog;
  const state = {
    blocks: overrides.blocks ? overrides.blocks.map((block) => ({ ...block })) : [],
    selected: overrides.selected ? { ...overrides.selected } : null,
    captures: overrides.captures ? overrides.captures.map((capture) => ({ ...(capture as object) })) : [],
    irs: overrides.irs ? overrides.irs.map((ir) => ({ ...(ir as object) })) : [],
    otherCaptures: overrides.otherCaptures
      ? overrides.otherCaptures.map((capture) => ({ ...(capture as object) }))
      : undefined,
    versionCaptures: overrides.versionCaptures
      ? overrides.versionCaptures.map((capture) => ({ ...(capture as object) }))
      : undefined,
    topology: overrides.topology ? [...overrides.topology] : [],
    preset: overrides.preset ? { ...overrides.preset } : { setlist: 0, number: 1, name: "Clean" },
    snapshots: overrides.snapshots ?? [],
    snapshot: overrides.snapshot ?? 0,
    undoAt: 0,
    undoSize: 16,
  } as unknown as PresetState;
  server.state = state;
  server.dsp = overrides.dsp === undefined ? { 0: { used: 10, budget: 75, level: "ok" }, 1: { used: 70, budget: 75 } } : overrides.dsp;
  server.dspCosts = overrides.dspCosts ?? {};
  server.look = overrides.look === undefined ? null : overrides.look;
  server.library = (overrides.library === undefined ? null : overrides.library) as ServerSnapshot["library"];
  server.floor = (overrides.floor === undefined ? null : overrides.floor) as ServerSnapshot["floor"];
  server.options = overrides.options ?? {};
  server.toneTray = (overrides.toneTray ?? null) as ServerSnapshot["toneTray"];
  return server;
}

export function viewFacts(overrides: ViewSnapshotOverrides = {}): { server: ServerSnapshot; facts: BlockFactsService } {
  const server = viewServer(overrides);
  return { server, facts: new BlockFactsService(server) };
}

export const ampBlock: Block = {
  dsp: 0,
  id: "block1",
  model: "amp",
  path: 0,
  position: 0,
  enabled: true,
};

export const namBlock: Block = {
  dsp: 0,
  id: "block2",
  model: "nam",
  slot: 3,
  path: 0,
  position: 1,
  enabled: true,
};

export const irBlock: Block = {
  dsp: 0,
  id: "block3",
  model: "HD2_ImpulseResponse1024",
  slot: 5,
  path: 0,
  position: 2,
  enabled: true,
};

export const delayBlock: Block = {
  dsp: 1,
  id: "block4",
  model: "delay",
  path: 0,
  position: 0,
  enabled: false,
};
