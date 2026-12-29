// The NAM library and the Floor's IR slots: the library view models, the slot facts, the library's own actions, and
// the click/drag semantics shared with the Captures and IRs drawers.

import {
  workbenchLibraryWords,
  workbenchLoadedUse,
  workbenchSlotRows,
  workbenchSlotUsers,
} from "../../../domain/workbench";
import type { SlotRow } from "../../../domain/workbench/library/slots";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService } from "./BlockFactsService";
import type { ChainService } from "./ChainService";
import type { LevelsService } from "./LevelsService";
import type { ServerSnapshot } from "./ServerSnapshotStore";

export interface LibraryRow {
  id?: string;
  name?: string;
  gear?: string;
  instrument?: string;
  gearLabel?: string;
  added?: string;
  irSlots?: number[];
  [key: string]: unknown;
}

export interface LibrarySlotFact extends SlotRow {
  users?: unknown[];
  here?: boolean;
  libRow?: LibraryRow | null;
  version?: string | null;
}

export interface LibraryKind {
  tile?: string;
  drag?: string;
  tint?: number[];
  select?: string;
  model(): string;
  fits(block: Block): boolean;
  swap(block: Block, item: unknown): void;
  add(place: { dsp: number; lane: number; place: number }, item: unknown): void;
}

export interface LibraryDragTarget {
  kind: "tile" | "slot";
  dsp: number;
  id?: string;
  lane?: number;
  place?: number;
}

export interface LibraryServiceDeps {
  server: ServerSnapshot;
  dispatch: (action: unknown) => void;
  ask: (name: string, value?: unknown) => void;
  toast: (text: string) => void;
  blockFacts: BlockFactsService;
  chainService: ChainService;
  levelsService: LevelsService;
  getView: () => WorkbenchViewState;
  demo: () => boolean;
  dispatchViewHeader: (full: string, sub: string) => void;
  subtitle: () => string;
  irIcon: () => string;
  setlistOf: () => number | null;
}

const LIBRARY_WORDS = {
  empty: "No captures yet. Import .nam files, or find some on TONE3000.",
  none: "No capture matches.",
};

export class LibraryService {
  private libWhere = "all";
  private libGear: string | null = null;
  private libInstrument = "";
  private libQuery = "";
  private libQueryText = "";
  private libSort = "newest";
  private libLayout = "pictures";
  private libSelected = "";
  private libTab = "captures";
  private slotFilter = "all";
  private slotQuery = "";
  private slotQueryText = "";
  private slotSelected: number | null = null;
  private readonly slotChecked = new Set<number>();

  constructor(private readonly deps: LibraryServiceDeps) {}

  publish(): void {
    const view = this.deps.getView();
    if (view.full !== "library" || !this.deps.server.catalog || !this.deps.server.state) return;
    const data = this.buildLibraryData();
    this.deps.dispatch({ type: "ui", patch: { libraryView: data } });
    const said = data.words as { trouble?: string };
    const all = data.all as unknown[];
    this.deps.dispatchViewHeader(
      "library",
      this.deps.subtitle() +
        " · " +
        (said.trouble ? "not available right now" : all.length + " capture" + (all.length === 1 ? "" : "s")),
    );
  }

  setFilter(
    patch:
      | {
          tab?: string;
          where?: string;
          gear?: string | null;
          instrument?: string;
          query?: string;
          sort?: string;
          layout?: string;
          selected?: string;
          slotFilter?: string;
          slotQuery?: string;
          slotSelected?: number | null;
          checked?: number[];
        }
      | null
      | undefined,
  ): void {
    if (!patch) return;
    if (patch.tab !== undefined) this.libTab = patch.tab;
    if (patch.where !== undefined) this.libWhere = patch.where;
    if (patch.gear !== undefined) this.libGear = patch.gear;
    if (patch.instrument !== undefined) this.libInstrument = patch.instrument;
    if (patch.query !== undefined) {
      this.libQueryText = String(patch.query || "");
      this.libQuery = this.libQueryText.trim().toLowerCase();
    }
    if (patch.sort !== undefined) this.libSort = patch.sort;
    if (patch.layout !== undefined) this.libLayout = patch.layout;
    if (patch.selected !== undefined) this.libSelected = String(patch.selected);
    if (patch.slotFilter !== undefined) this.slotFilter = patch.slotFilter;
    if (patch.slotQuery !== undefined) {
      this.slotQueryText = String(patch.slotQuery || "");
      this.slotQuery = this.slotQueryText.trim().toLowerCase();
    }
    if (patch.slotSelected !== undefined) this.slotSelected = patch.slotSelected;
    if (patch.checked !== undefined) {
      this.slotChecked.clear();
      for (const slot of patch.checked) this.slotChecked.add(slot);
    }
    this.publish();
  }

  toggleCheck(slot: number): void {
    if (this.slotChecked.has(slot)) this.slotChecked.delete(slot);
    else this.slotChecked.add(slot);
    this.publish();
  }

  clear(slots: Iterable<number> | null | undefined): boolean {
    const list = Array.from(slots || []);
    if (!list.length) return false;
    this.deps.ask("clear", { slots: list });
    for (const slot of list) this.slotChecked.delete(slot);
    this.publish();
    return true;
  }

  showCapture(id: string | null | undefined): void {
    if (!id) return;
    this.libTab = "captures";
    this.libWhere = "all";
    this.libGear = null;
    this.libInstrument = "";
    this.libQuery = "";
    this.libQueryText = "";
    this.libSelected = id;
    this.publish();
  }

  picture(row: unknown): void {
    this.deps.dispatch({ type: "picture-picker", row });
  }

  libAsk(doing: string, row: LibraryRow | null | undefined, value?: unknown): void {
    this.deps.ask("library", { do: doing, id: row ? row.id : null, value });
  }

  put(kind: LibraryKind, capture: LibraryRow): void {
    const block = this.deps.blockFacts.current();
    if (!block || !this.deps.blockFacts.isChain(block) || (!this.deps.demo() && !kind.fits(block))) {
      this.deps.toast(kind.select || "");
      return;
    }
    if (block.slot !== capture.slot) kind.swap(block, capture);
  }

  dragInfo(which: string, kind: LibraryKind, capture: LibraryRow): Record<string, unknown> {
    return {
      which,
      dragClass: kind.drag,
      tint: kind.tint,
      slot: capture.slot,
      pictureUrls: which === "captures" ? this.deps.blockFacts.captureUrls(capture) : [],
      irIcon: which === "irs" ? this.deps.irIcon() : "",
      allowed: [0, 1].filter((dsp) => this.deps.chainService.fitsOn({ model: kind.model(), dsp: -1 } as Block, dsp)),
    };
  }

  drop(kind: LibraryKind, capture: LibraryRow, target: LibraryDragTarget | null): void {
    if (!target) return;
    if (target.kind === "tile") {
      const state = this.deps.server.state;
      const block = state?.blocks.find((entry) => entry.dsp === target.dsp && entry.id === target.id);
      if (block && kind.fits(block) && block.slot !== capture.slot) kind.swap(block, capture);
      return;
    }
    kind.add({ dsp: target.dsp, lane: target.lane as number, place: target.place as number }, capture);
  }

  private buildLibraryData(): Record<string, unknown> {
    const state = this.deps.server.state;
    const all = this.allRows();
    const rows = this.libRows();
    if (
      this.libTab === "captures" &&
      this.deps.server.library &&
      rows.length &&
      !rows.some((row) => row.id === this.libSelected)
    ) {
      this.libSelected = String(rows[0]?.id || "");
    }
    if (this.libTab === "slots") {
      const facts = this.slotFacts();
      if (!facts.some((row) => row.slot === this.slotSelected))
        this.slotSelected = facts.length ? (facts[0]?.slot ?? null) : null;
      this.pruneChecked(facts);
    }
    const said = this.deps.server.library
      ? workbenchLibraryWords(this.deps.server.library, all.length, rows.length, LIBRARY_WORDS)
      : { trouble: "", empty: "", none: "" };
    return {
      tab: this.libTab,
      tabs: [
        ["captures", "Captures"],
        ["slots", this.deps.demo() ? "Demo slots" : "Floor slots"],
      ].map(([key, label]) => ({ key, label })),
      library: this.deps.server.library,
      state,
      catalog: this.deps.server.catalog,
      rows,
      all,
      selected: this.libSelected,
      filter: {
        where: this.libWhere,
        gear: this.libGear,
        instrument: this.libInstrument,
        query: this.libQueryText,
        sort: this.libSort,
        layout: this.libLayout,
      },
      slot: {
        filter: this.slotFilter,
        query: this.slotQueryText,
        selected: this.slotSelected,
        checked: [...this.slotChecked],
      },
      floorStatus: this.deps.levelsService.floor,
      session: this.deps.levelsService.session,
      usage: this.deps.server.usage,
      previews: this.deps.server.previews,
      demo: this.deps.demo(),
      words: said,
    };
  }

  private pruneChecked(facts: LibrarySlotFact[]): void {
    for (const slot of [...this.slotChecked]) {
      if (!facts.some((row) => row.slot === slot && !row.here)) this.slotChecked.delete(slot);
    }
  }

  private allRows(): LibraryRow[] {
    const library = this.deps.server.library as { rows?: LibraryRow[] } | null;
    return Array.isArray(library?.rows) ? library.rows : [];
  }

  private libRows(): LibraryRow[] {
    const rows = this.allRows().filter(
      (row) =>
        (this.libWhere === "all" || (this.libWhere === "floor") === onFloor(row)) &&
        (this.libGear === null || row.gear === this.libGear) &&
        (!this.libInstrument || row.instrument === this.libInstrument || row.instrument === "any") &&
        (!this.libQuery || String(row.name).toLowerCase().includes(this.libQuery)),
    );
    const byName = (a: LibraryRow, b: LibraryRow): number => String(a.name || "").localeCompare(String(b.name || ""));
    const sorters: Record<string, (a: LibraryRow, b: LibraryRow) => number> = {
      newest: (a, b) => String(b.added).localeCompare(String(a.added)) || byName(a, b),
      name: byName,
      kind: (a, b) => String(a.gearLabel).localeCompare(String(b.gearLabel)) || byName(a, b),
      slot: (a, b) => ((a.irSlots || [])[0] || 999) - ((b.irSlots || [])[0] || 999) || byName(a, b),
    };
    const sorter = sorters[this.libSort] || sorters["newest"];
    return rows.sort(sorter as (a: LibraryRow, b: LibraryRow) => number);
  }

  private slotFacts(): LibrarySlotFact[] {
    const state = this.deps.server.state;
    if (!state) return [];
    const rows = workbenchSlotRows(
      state.captures,
      state.irs,
      (state as { otherCaptures?: unknown }).otherCaptures,
    ) as LibrarySlotFact[];
    const here = new Map<number, string>();
    for (const block of state.blocks || [])
      if (Number.isInteger(block.slot)) here.set(block.slot as number, "Path " + (block.dsp + 1));
    const loaded = state.preset ? { setlist: this.deps.setlistOf(), number: state.preset.number } : null;
    const versions = new Map<number, { slot?: number; id?: string; version?: number }>(
      ((state as { versionCaptures?: Array<{ slot?: number; id?: string; version?: number }> }).versionCaptures || [])
        .filter((version) => version && Number.isInteger(version.slot))
        .map((version) => [version.slot as number, version]),
    );
    const usage = this.deps.server.usage;
    const mine = workbenchLoadedUse(usage, loaded as { setlist?: unknown; number?: unknown } | null);
    const all = this.allRows();
    for (const row of rows) {
      row.users = workbenchSlotUsers(usage, row.slot, loaded as { setlist?: unknown; number?: unknown } | null);
      row.here = here.has(row.slot);
      if (mine && !row.here && (mine.slots || []).includes(row.slot)) {
        (row.users as Array<Record<string, unknown>>).push({
          setlist: mine.setlist,
          preset: mine.preset,
          name: String(mine.name || "") + " (as saved)",
        });
      }
      const version = row.kind === "capture" ? versions.get(row.slot) : null;
      row.libRow =
        row.kind !== "capture"
          ? null
          : version
            ? all.find((entry) => entry.id === version.id) || null
            : all.find((entry) => (entry.irSlots || []).includes(row.slot)) || null;
      row.version = version ? String(version.version) : row.libRow ? "original" : null;
    }
    return rows;
  }
}

function onFloor(row: LibraryRow): boolean {
  return (row.irSlots || []).length > 0;
}
