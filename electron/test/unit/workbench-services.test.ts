import { describe, expect, it } from "vitest";

import { BlockFactsService, NAM_TINT, NEUTRAL } from "../../src/renderer/workbench/services/BlockFactsService";
import { ChainService } from "../../src/renderer/workbench/services/ChainService";
import type { ChainServiceDeps } from "../../src/renderer/workbench/services/ChainService";
import { emptySnapshot } from "../../src/renderer/workbench/services/ServerSnapshotStore";
import type { Catalog } from "../../src/shared/types/catalog";
import type { Block, PresetState } from "../../src/shared/types/preset";

const catalog = {
  models: {
    amp: {
      name: "US Double Nrm",
      category: "Amp",
      key: "amp",
      tint: [11, 22, 33],
      pictures: ["/assets/amp.png"],
      stereo: true,
    },
    nam: { name: "NAM", category: "Amp", key: "amp", pictures: ["/assets/nam.png"], bypass: true },
    HD2_ImpulseResponse: { name: "IR", category: "IR", key: "ir" },
  },
  nam: ["nam"],
  nam_kinds: [{ name: "NAM", gears: ["amp"] }],
  captures: { pictures: ["https://pics.example/{icon}.png"] },
  loads: { amp: 20, nam: 35 },
  loadsStereo: { amp: 30 },
  inputs: ["Guitar", "Mic"],
  outputs: ["Left", "Right"],
} as unknown as Catalog;

function snapshot(
  blocks: Block[],
  captures: unknown[],
  irs: unknown[] = [],
  selected = { dsp: 0, id: "block1" },
): ReturnType<typeof emptySnapshot> {
  const server = emptySnapshot(true);
  server.catalog = catalog;
  server.state = {
    blocks,
    selected,
    captures,
    irs,
  } as unknown as PresetState;
  server.dsp = { 0: { used: 10, budget: 75 }, 1: { used: 70, budget: 75 } };
  return server;
}

describe("BlockFactsService", () => {
  const amp: Block = { dsp: 0, id: "block1", model: "amp", path: 0, position: 0, enabled: true };
  const namBlock: Block = { dsp: 0, id: "block3", model: "nam", slot: 3, path: 0, position: 2, enabled: true };
  const irBlock: Block = {
    dsp: 0,
    id: "block4",
    model: "HD2_ImpulseResponse001",
    slot: 5,
    path: 0,
    position: 3,
    enabled: true,
  };
  const facts = new BlockFactsService(
    snapshot(
      [amp, namBlock, irBlock],
      [{ slot: 3, name: "My Capture", icon: "abc", gear: "amp" }],
      [{ slot: 5, name: "My IR" }],
    ),
  );

  it("resolves models, titles, captures, IRs and stereo facts", () => {
    expect(facts.model(amp).name).toBe("US Double Nrm");
    expect(facts.title(amp)).toBe("US Double Nrm");
    expect(facts.title(namBlock)).toBe("My Capture");
    expect(facts.title(irBlock)).toBe("My IR");
    expect(facts.isChain(amp)).toBe(true);
    expect(facts.isNam(namBlock)).toBe(true);
    expect(facts.isIr(irBlock)).toBe(true);
    expect(facts.irOn(irBlock)?.name).toBe("My IR");
    expect(facts.kindOf(namBlock)).toBe("NAM");
    expect(facts.kindOf(amp)).toBe("Amp");
    expect(facts.stereoBlock({ ...amp, stereo: true })).toBe(true);
    expect(facts.stereoSwitch("amp")).toBe(true);
    expect(facts.stereoWord(amp)).toBe("mono");
    expect(facts.stereoWord({ ...amp, stereo: true })).toBe("stereo");
    expect(facts.unitShare(75)).toBe(100);
    expect(facts.current()?.id).toBe("block1");
  });

  it("uses capture pictures before the model picture and keeps NAM tint", () => {
    expect(facts.pictures(namBlock)[0]).toBe("https://pics.example/abc.png");
    expect(facts.pictures(amp)).toEqual(["/assets/amp.png"]);
    expect(facts.tint(namBlock)).toEqual(NAM_TINT);
    expect(facts.tint({ ...amp, model: "missing" })).toEqual(NEUTRAL);
    expect(facts.capture(amp)).toBeNull();
    expect(facts.capture(namBlock)?.name).toBe("My Capture");
  });

  it("uses declared DSP costs and defaults", () => {
    expect(facts.costOf("amp")).toBe(20);
    expect(facts.costOf("amp", true)).toBe(30);
    expect(facts.declaredCost(namBlock)).toBe(true);
    expect(facts.declaredCost(amp)).toBe(false);
    expect(facts.slotLabel(5)).toBe("");
    const irFacts = new BlockFactsService(
      snapshot([irBlock], [], [{ slot: 5, name: "My IR" }], { dsp: 0, id: "block4" }),
    );
    expect(irFacts.slotLabel(5)).toBe("5: My IR");
  });
});

describe("ChainService", () => {
  const amp: Block = { dsp: 0, id: "block1", model: "amp", path: 0, position: 0, enabled: true };

  function deps(server: ReturnType<typeof emptySnapshot>): ChainServiceDeps {
    const blockFacts = new BlockFactsService(server);
    return {
      server,
      setBoard: () => {},
      ask: () => {},
      blockFacts,
      tone3000: { previewKey: () => "none", previewNow: () => null } as unknown as ChainServiceDeps["tone3000"],
      getLayout: () => "workbench",
      getPicking: () => null,
      getBlockView: () => null,
      getShown: () => "",
      measureBoard: () => 800,
      stage: {
        sizes: () => ({ YA: 0, YB: 0, TILE_H: 0, TILE_TOP: 0, TILE_W: 0, TAG: 0 }),
        pictures: () => [],
        gearClass: () => [],
        sceneName: () => "",
        pinned: () => false,
        key: () => "key",
      },
    };
  }

  it("checks DSP headroom before moving a block to another path", () => {
    const service = new ChainService(deps(snapshot([amp], [])));
    expect(service.fitsOn(amp, 0)).toBe(true);
    expect(service.fitsOn(amp, 1)).toBe(false);
  });

  it("uses the pending ask for shown blocks until it settles", () => {
    const server = snapshot([amp], []);
    const service = new ChainService(deps(server));
    expect(service.shownBlocks().some((block) => block.id === "block1")).toBe(true);
  });
});
