import { describe, expect, it } from "vitest";

import {
  allLibraryRows,
  applyLibraryFilter,
  createLibraryFilters,
  libraryRows,
  pruneChecked,
} from "../../src/renderer/workbench/services/LibraryFilters";
import { buildSlotFacts } from "../../src/renderer/workbench/services/LibrarySlotFacts";
import { buildLibraryData } from "../../src/renderer/workbench/services/LibraryViewModels";
import type { LibraryRow, LibrarySlotFact } from "../../src/renderer/workbench/services/LibraryTypes";
import { viewFacts } from "./fixtures/workbenchView";

const rows: LibraryRow[] = [
  {
    id: "r1",
    name: "Zeta",
    gear: "amp",
    instrument: "guitar",
    gearLabel: "Amp",
    added: "2026-02-01",
    irSlots: [3],
  },
  {
    id: "r2",
    name: "Alpha",
    gear: "pedal",
    instrument: "any",
    gearLabel: "Pedal",
    added: "2026-01-01",
    irSlots: [],
  },
  {
    id: "r3",
    name: "Beta",
    gear: "amp",
    instrument: "bass",
    gearLabel: "Amp",
    added: "2026-02-01",
    irSlots: [5],
  },
];

function libFilters() {
  return createLibraryFilters();
}

describe("library filters", () => {
  it("starts with the default filter state and applies patches", () => {
    const filters = libFilters();
    expect(filters).toEqual({
      tab: "captures",
      where: "all",
      gear: null,
      instrument: "",
      query: "",
      queryText: "",
      sort: "newest",
      layout: "pictures",
      selected: "",
      slotFilter: "all",
      slotQuery: "",
      slotQueryText: "",
      slotSelected: null,
      slotChecked: new Set<number>(),
    });
    applyLibraryFilter(filters, null);
    applyLibraryFilter(filters, undefined);
    expect(filters).toEqual(libFilters());
    applyLibraryFilter(filters, {
      tab: "slots",
      where: "floor",
      gear: "amp",
      instrument: "guitar",
      query: "  Amp  ",
      sort: "name",
      layout: "rows",
      selected: "r1",
      slotFilter: "ir",
      slotQuery: " 3 ",
      slotSelected: 3,
      checked: [3, 5],
    });
    expect(filters).toEqual({
      tab: "slots",
      where: "floor",
      gear: "amp",
      instrument: "guitar",
      query: "amp",
      queryText: "  Amp  ",
      sort: "name",
      layout: "rows",
      selected: "r1",
      slotFilter: "ir",
      slotQuery: "3",
      slotQueryText: " 3 ",
      slotSelected: 3,
      slotChecked: new Set([3, 5]),
    });
    applyLibraryFilter(filters, { gear: null, query: null as unknown as string, checked: [] });
    expect(filters.gear).toBeNull();
    expect(filters.query).toBe("");
    expect(filters.queryText).toBe("");
    expect(filters.slotChecked.size).toBe(0);
    applyLibraryFilter(filters, { checked: [7] });
    expect([...filters.slotChecked]).toEqual([7]);
  });

  it("reads the library rows and filters them by place, gear, instrument and query", () => {
    expect(allLibraryRows(null)).toEqual([]);
    expect(allLibraryRows({ rows: "x" })).toEqual([]);
    expect(allLibraryRows({ rows })).toBe(rows);
    const filters = libFilters();
    expect(libraryRows(rows, filters).map((row) => row.name)).toEqual(["Beta", "Zeta", "Alpha"]);
    expect(libraryRows(rows, { ...filters, where: "floor" }).map((row) => row.name)).toEqual(["Beta", "Zeta"]);
    expect(libraryRows(rows, { ...filters, where: "pc" }).map((row) => row.name)).toEqual(["Alpha"]);
    expect(libraryRows(rows, { ...filters, gear: "amp" }).map((row) => row.name)).toEqual(["Beta", "Zeta"]);
    expect(libraryRows(rows, { ...filters, instrument: "guitar" }).map((row) => row.name)).toEqual(["Zeta", "Alpha"]);
    expect(libraryRows(rows, { ...filters, instrument: "bass" }).map((row) => row.name)).toEqual(["Beta", "Alpha"]);
    expect(libraryRows(rows, { ...filters, query: "bet" }).map((row) => row.name)).toEqual(["Beta"]);
    expect(libraryRows(rows, { ...filters, query: "zzz" })).toEqual([]);
    expect(libraryRows(rows, { ...filters, sort: "name" }).map((row) => row.name)).toEqual(["Alpha", "Beta", "Zeta"]);
    expect(libraryRows(rows, { ...filters, sort: "kind" }).map((row) => row.name)).toEqual(["Beta", "Zeta", "Alpha"]);
    expect(libraryRows(rows, { ...filters, sort: "slot" }).map((row) => row.name)).toEqual(["Zeta", "Beta", "Alpha"]);
    expect(libraryRows(rows, { ...filters, sort: "unknown" }).map((row) => row.name)).toEqual([
      "Beta",
      "Zeta",
      "Alpha",
    ]);
    expect(rows.map((row) => row.name)).toEqual(["Zeta", "Alpha", "Beta"]);
    expect(libraryRows([{ id: "x" }], libFilters()).map((row) => row.id)).toEqual(["x"]);
  });

  it("prunes checked slots that are not free on the Floor", () => {
    const filters = libFilters();
    filters.slotChecked = new Set([3, 5, 9]);
    pruneChecked(filters, [
      { slot: 3, name: "A", kind: "capture", here: false },
      { slot: 5, name: "B", kind: "capture", here: true },
    ] as LibrarySlotFact[]);
    expect([...filters.slotChecked]).toEqual([3]);
    pruneChecked(filters, []);
    expect(filters.slotChecked.size).toBe(0);
  });
});

describe("library slot facts", () => {
  it("decorates the slot rows with usage, loaded presets, versions and library rows", () => {
    const { server } = viewFacts({
      blocks: [
        { dsp: 0, id: "block2", model: "nam", slot: 3, path: 0, position: 0, enabled: true },
        { dsp: 1, id: "block4", model: "nam", slot: 5, path: 0, position: 0, enabled: true },
      ],
      captures: [
        { slot: 3, name: "Cap 3" },
        { slot: 8, name: "Cap 8" },
        { slot: 9, name: "Cap 9" },
      ],
      irs: [{ slot: 5, name: "IR 5" }],
      otherCaptures: [{ slot: 4, name: "Other 4" }],
      versionCaptures: [
        { slot: 3, id: "lib1", version: 2 },
        { slot: 9, id: "missing", version: 3 },
        { slot: 1.5, id: "bad", version: 1 },
      ],
      preset: { setlist: 0, number: 1, name: "Loaded" },
    });
    const usage = [
      { setlist: 0, preset: 2, name: "SavedUser", slots: [3] },
      { setlist: 0, preset: 1, name: "LoadedUser", slots: [3, 5, 8] },
    ];
    const all: LibraryRow[] = [
      { id: "lib1", name: "Lib 3", irSlots: [3] },
      { id: "lib2", name: "Lib 4", irSlots: [4] },
    ];
    const facts = buildSlotFacts(server.state, usage, all, () => 0);
    expect(buildSlotFacts(null, usage, all, () => 0)).toEqual([]);
    expect(facts.map((row) => row.slot)).toEqual([3, 4, 5, 8, 9]);
    const bySlot = (slot: number) => facts.find((row) => row.slot === slot)!;
    expect(bySlot(3)).toMatchObject({
      slot: 3,
      kind: "capture",
      here: true,
      users: [{ setlist: 0, preset: 2, name: "SavedUser" }],
      version: "2",
    });
    expect(bySlot(3).libRow).toBe(all[0]);
    expect(bySlot(4)).toMatchObject({
      slot: 4,
      kind: "capture",
      here: false,
      users: [],
      version: "original",
    });
    expect(bySlot(4).libRow).toBe(all[1]);
    expect(bySlot(5)).toMatchObject({
      slot: 5,
      kind: "ir",
      here: true,
      users: [],
      libRow: null,
      version: null,
    });
    expect(bySlot(8)).toMatchObject({
      slot: 8,
      here: false,
      version: null,
      libRow: null,
      users: [{ setlist: 0, preset: 1, name: "LoadedUser (as saved)" }],
    });
    expect(bySlot(9)).toMatchObject({ version: "3", libRow: null });
    const noBlocks = viewFacts({
      captures: [{ slot: 3, name: "Cap" }],
      preset: { setlist: 0, number: 1, name: "Loaded" },
    });
    const noBlocksState = { ...noBlocks.server.state, blocks: undefined } as never;
    expect(buildSlotFacts(noBlocksState, null, [], () => 0)[0]).toMatchObject({ here: false, users: [] });
    const noPreset = viewFacts({
      blocks: [],
      captures: [{ slot: 3, name: "Cap" }],
      preset: { setlist: 0, number: 1, name: "Loaded" },
    });
    noPreset.server.state!.preset = null;
    expect(buildSlotFacts(noPreset.server.state, usage, all, () => null)[0]).toMatchObject({
      slot: 3,
      here: false,
    });
  });
});

describe("library view data", () => {
  it("assembles tabs, filters, slot state and the library words", () => {
    const filters = libFilters();
    filters.tab = "slots";
    filters.where = "floor";
    filters.gear = "amp";
    filters.instrument = "guitar";
    filters.queryText = "Amp";
    filters.query = "amp";
    filters.sort = "name";
    filters.layout = "rows";
    filters.selected = "r1";
    filters.slotFilter = "ir";
    filters.slotQueryText = "3";
    filters.slotQuery = "3";
    filters.slotSelected = 3;
    filters.slotChecked = new Set([3]);
    const input = {
      filters,
      rows: rows.slice(0, 2),
      all: rows,
      library: { problem: { text: "Cannot read the library" } },
      state: { blocks: [] },
      catalog: { models: {} },
      floor: { ready: true },
      session: "session",
      usage: [{ slots: [3] }],
      previews: [{ slot: 3 }],
      demo: false,
    };
    const data = buildLibraryData(input as never);
    expect(data).toEqual({
      tab: "slots",
      tabs: [
        { key: "captures", label: "Captures" },
        { key: "slots", label: "Floor slots" },
      ],
      library: input.library,
      state: input.state,
      catalog: input.catalog,
      rows: input.rows,
      all: input.all,
      selected: "r1",
      filter: {
        where: "floor",
        gear: "amp",
        instrument: "guitar",
        query: "Amp",
        sort: "name",
        layout: "rows",
      },
      slot: {
        filter: "ir",
        query: "3",
        selected: 3,
        checked: [3],
      },
      floorStatus: input.floor,
      session: "session",
      usage: input.usage,
      previews: input.previews,
      demo: false,
      words: { trouble: "Cannot read the library", empty: "" },
    });
    const demo = buildLibraryData({ ...input, demo: true } as never);
    expect(demo.tabs).toEqual([
      { key: "captures", label: "Captures" },
      { key: "slots", label: "Demo slots" },
    ]);
    expect(demo.words).toEqual({ trouble: "Cannot read the library", empty: "" });
    const empty = buildLibraryData({ ...input, library: null, all: [], rows: [] } as never);
    expect(empty.words).toEqual({ trouble: "", empty: "", none: "" });
    const noMatch = buildLibraryData({
      ...input,
      library: { problem: { text: "Cannot read" } },
      rows: [],
      all: rows,
    } as never);
    expect(noMatch.words).toEqual({ trouble: "Cannot read", empty: "No capture matches." });
    const healthyEmpty = buildLibraryData({ ...input, library: {}, rows: [], all: [] } as never);
    expect(healthyEmpty.words).toEqual({
      trouble: "",
      empty: "No captures yet. Import .nam files, or find some on TONE3000.",
    });
  });
});
