// The NAM library and the Floor's IR slots: the library view models, the slot facts, the library's own actions, and
// the click/drag semantics shared with the Captures and IRs drawers.

import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService } from "./BlockFactsService";
import type { ChainService } from "./ChainService";
import type { LevelsService } from "./LevelsService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { allLibraryRows, applyLibraryFilter, createLibraryFilters, libraryRows, pruneChecked } from "./LibraryFilters";
import type { LibraryFilterPatch, LibraryFilterState } from "./LibraryFilters";
import { buildSlotFacts } from "./LibrarySlotFacts";
import { buildLibraryData as buildLibraryDataView } from "./LibraryViewModels";
import type { LibraryDragTarget, LibraryKind, LibraryRow } from "./LibraryTypes";
import type { LibraryViewModel } from "../components/views/library/libraryTypes";
import type { PicturePickerModel } from "../models";
import type { LibraryDragModel } from "../models";
import { CaptureSelectionService } from "./CaptureSelectionService";
import type { CaptureSelectionModifiers } from "./CaptureSelectionService";
import { firmwareOperationView } from "./FirmwareOperationService";
import { namBlockPickBlocker } from "./NamBlockPickerService";

export type { LibraryDragTarget, LibraryKind, LibraryRow } from "./LibraryTypes";

export interface LibraryServiceDeps {
  server: ServerSnapshot;
  setLibraryView: (view: LibraryViewModel | null) => void;
  setPicturePicker: (row: PicturePickerModel | null) => void;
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

export class LibraryService {
  private readonly filters: LibraryFilterState = createLibraryFilters();
  private readonly captureSelection = new CaptureSelectionService();

  /** Initializes the LibraryService instance and its dependencies. */
  constructor(private readonly deps: LibraryServiceDeps) {}

  /** Implements the `publish` operation. */
  publish(): void {
    const view = this.deps.getView();
    if (view.full !== "library" || !this.deps.server.catalog || !this.deps.server.state) return;
    const data = this.buildLibraryData();
    const visibleIds = this.visibleCaptureIds();
    this.captureSelection.prune(visibleIds);
    data.captureChecked = this.captureSelection.ids(visibleIds);
    this.deps.setLibraryView(data as unknown as LibraryViewModel);
    const said = data.words as { trouble?: string };
    const all = data.all as unknown[];
    this.deps.dispatchViewHeader(
      "library",
      this.deps.subtitle() +
        " · " +
        (said.trouble ? "not available right now" : all.length + " capture" + (all.length === 1 ? "" : "s")),
    );
  }

  /** Sets the filter. */
  setFilter(patch: LibraryFilterPatch | null | undefined): void {
    if (!patch) return;
    applyLibraryFilter(this.filters, patch);
    this.captureSelection.prune(this.visibleCaptureIds());
    this.publish();
  }

  /** Applies one capture row click with the library's additive and range selection semantics. */
  selectCapture(id: string, modifiers: CaptureSelectionModifiers, visibleIds?: readonly string[]): void {
    const ids = visibleIds ?? this.visibleCaptureIds();
    this.captureSelection.click(ids, id, modifiers);
    this.filters.selected = id;
    this.publish();
  }

  /** Selects every currently visible capture row, or clears when every shown row is already selected. */
  selectAllCaptures(): void {
    const visible = this.visibleCaptureIds();
    if (visible.length && this.captureSelection.ids(visible).length === visible.length) this.captureSelection.clear();
    else this.captureSelection.selectAll(visible);
    this.publish();
  }

  /** Confirms nothing here; the view confirms, then this asks Main to remove each chosen capture. */
  removeCaptures(ids: readonly string[]): void {
    if (!ids.length) return;
    this.deps.ask("library", { do: "removeMany", ids: [...ids] });
    this.captureSelection.clear();
    this.publish();
  }

  /** Asks Main to install the chosen captures in free slots, where the connected firmware stores captures in IR slots. */
  placeCaptures(ids: readonly string[]): void {
    if (!ids.length) return;
    this.deps.ask("levels", { do: "loadMany", arg: [...ids] });
    this.captureSelection.clear();
    this.publish();
  }

  /** Returns the current visible capture ids in display order. */
  private visibleCaptureIds(): string[] {
    return libraryRows(allLibraryRows(this.deps.server.library), this.filters)
      .map((row) => row.id)
      .filter((id): id is string => typeof id === "string");
  }

  /** Toggles the check. */
  toggleCheck(slot: number): void {
    const checked = this.filters.slotChecked;
    if (checked.has(slot)) checked.delete(slot);
    else checked.add(slot);
    this.publish();
  }

  /** Implements the `clear` operation. */
  clear(slots: Iterable<number> | null | undefined): boolean {
    const list = Array.from(slots || []);
    if (!list.length) return false;
    this.deps.ask("clear", { slots: list });
    for (const slot of list) this.filters.slotChecked.delete(slot);
    this.publish();
    return true;
  }

  /** Shows the capture. */
  showCapture(id: string | null | undefined): void {
    if (!id) return;
    this.filters.tab = "captures";
    this.filters.where = "all";
    this.filters.gear = null;
    this.filters.instrument = "";
    this.filters.query = "";
    this.filters.queryText = "";
    this.filters.selected = id;
    this.publish();
  }

  /** Implements the `picture` helper in the library service module. */
  picture(row: unknown): void {
    this.deps.setPicturePicker(row as PicturePickerModel | null);
  }

  /** Implements the `libAsk` helper in the library service module. */
  libAsk(doing: string, row: LibraryRow | null | undefined, value?: unknown): void {
    this.deps.ask("library", { do: doing, id: row ? row.id : null, value });
  }

  /** Implements the `put` helper in the library service module. */
  put(kind: LibraryKind, capture: LibraryRow): void {
    const block = this.deps.blockFacts.current();
    if (!block || !this.deps.blockFacts.isChain(block) || (!this.deps.demo() && !kind.fits(block))) {
      this.deps.toast(kind.select || "");
      return;
    }
    if (block.slot !== capture.slot) kind.swap(block, capture);
  }

  /** Implements the `dragInfo` helper in the library service module. */
  dragInfo(which: string, kind: LibraryKind, capture: LibraryRow): LibraryDragModel {
    const model = kind.model();
    const unavailable = !!namBlockPickBlocker(firmwareOperationView.capabilitySnapshot(), model);
    return {
      which,
      dragClass: kind.drag,
      tint: kind.tint,
      slot: capture.slot,
      pictureUrls: which === "captures" ? this.deps.blockFacts.captureUrls(capture) : [],
      irIcon: which === "irs" ? this.deps.irIcon() : "",
      allowed: unavailable
        ? []
        : [0, 1].filter((dsp) => this.deps.chainService.fitsOn({ model, dsp: -1 } as Block, dsp)),
    };
  }

  /** Implements the `drop` helper in the library service module. */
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

  /** Builds the library data. */
  private buildLibraryData(): Record<string, unknown> {
    const state = this.deps.server.state;
    const all = allLibraryRows(this.deps.server.library);
    const rows = libraryRows(all, this.filters);
    if (
      this.filters.tab === "captures" &&
      this.deps.server.library &&
      rows.length &&
      !rows.some((row) => row.id === this.filters.selected)
    ) {
      this.filters.selected = String(rows[0]?.id || "");
    }
    if (this.filters.tab === "slots") {
      const facts = buildSlotFacts(state, this.deps.server.usage, all, () => this.deps.setlistOf());
      if (!facts.some((row) => row.slot === this.filters.slotSelected))
        this.filters.slotSelected = facts.length ? (facts[0]?.slot ?? null) : null;
      pruneChecked(this.filters, facts);
    }
    return buildLibraryDataView({
      filters: this.filters,
      rows,
      all,
      library: this.deps.server.library,
      state,
      catalog: this.deps.server.catalog,
      floor: this.deps.levelsService.floor,
      session: this.deps.levelsService.session,
      usage: this.deps.server.usage,
      previews: this.deps.server.previews,
      demo: this.deps.demo(),
    });
  }
}
