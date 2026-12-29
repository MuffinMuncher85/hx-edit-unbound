// The Workbench inspector: the selected block's view, the model/capture picker, the endpoint chooser and the click
// rule (line one up, replace on the second click or Enter), plus the replace feedback shown before HX Edit answers.

import {
  WORKBENCH_ADD_SELECT_MS,
  sameBlock,
  workbenchSecondClick,
  workbenchSwapRepeat,
} from "../../../domain/workbench";
import type { ClickTrack } from "../../../domain/workbench/chain/selection";
import type { Block } from "../../../shared/types/preset";
import type { CaptureFacts } from "./BlockFactsService";
import type {
  CatalogWithLists,
  EndpointChoice,
  InspectorPickItem,
  InspectorPicking,
  InspectorServiceDeps,
  Lined,
  Replaced,
  SwapAsked,
} from "./InspectorTypes";
import {
  buildBlockView,
  buildChoiceFacts,
  buildEndpointModel,
  buildInspectorModel,
  buildLinedItem,
  buildPickerModel,
  buildRoom,
  choiceKey as choiceKeyOf,
  choosePickChoices,
  endpointNow,
  isLinedItem,
  itemVersion as itemVersionOf,
  placeTargetOf,
  setPickHome,
} from "./InspectorViewModels";
import type { InspectorPickState } from "./InspectorViewModels";

export class InspectorService {
  picking: InspectorPicking | false = false;
  readonly snapHeld = new Map<string, unknown>();
  private readonly pickState: InspectorPickState = {
    pickedCategory: "",
    pickedTab: "",
    pickedKind: "",
    pickQuery: "",
    lastCategory: "",
  };
  private swapAsked: SwapAsked | null = null;
  private addingTimer: ReturnType<typeof setTimeout> | null = null;
  private lined: Lined | null = null;
  private replaced: Replaced | null = null;
  private choiceClicks: ClickTrack | null = null;
  private panelTab = "controls";

  constructor(private readonly deps: InspectorServiceDeps) {}

  hasLined(): boolean {
    return !!this.lined;
  }

  publish(): void {
    this.deps.dispatch({ type: "ui", patch: { inspector: this.buildInspectorModel() } });
  }

  setPanelTab(name: string): void {
    this.panelTab = name;
    this.publish();
  }

  setPickFilter(
    patch: { category?: string; captures?: boolean; tab?: string; kind?: string; query?: string } | null | undefined,
  ): void {
    if (!patch) return;
    if (patch.category !== undefined) {
      this.pickState.pickedCategory = this.pickState.lastCategory = patch.category;
      this.pickState.pickedTab = "";
      this.pickState.pickedKind = "";
      this.pickState.pickQuery = "";
    }
    if (patch.captures) {
      this.pickState.pickedCategory = "";
      this.pickState.pickedTab = "all";
      this.pickState.pickedKind = "";
      this.pickState.pickQuery = "";
    }
    if (patch.tab !== undefined) {
      this.pickState.pickedTab = patch.tab;
      this.pickState.pickQuery = "";
    }
    if (patch.kind !== undefined) {
      this.pickState.pickedKind = patch.kind;
      this.pickState.pickQuery = "";
    }
    if (patch.query !== undefined) this.pickState.pickQuery = String(patch.query || "");
    this.publish();
  }

  pick(item: unknown, how?: string): void {
    const block = this.picking && this.picking.empty ? placeTargetOf(this.picking) : this.deps.blockFacts.current();
    if (block && item) this.pickRule(block, item as InspectorPickItem, how || "click");
  }

  endpoint(choice: unknown, how?: string): void {
    const block = this.deps.blockFacts.current();
    if (block && choice) this.endpointRule(block, choice as EndpointChoice, how || "click");
  }

  chooseEndpoint(route: number): void {
    const block = this.deps.blockFacts.current();
    if (block) this.replaceEndpoint(block, route);
  }

  removeBlock(block: Block): void {
    if (!block || !this.deps.blockFacts.isChain(block)) return;
    this.deps.chainService.ask("remove", { dsp: block.dsp, id: block.id });
    if (this.picking) this.closePicker();
  }

  openPlacePicker(dsp: number, lane: number, place: number): void {
    if (this.picking && this.picking.adding) this.deps.chainService.addFollow = null;
    this.picking = { empty: true, dsp, lane, place };
    this.pickState.pickedCategory = this.pickState.lastCategory || ((this.catalog().lists || [])[0] || {}).name || "";
    this.pickState.pickedTab = "";
    this.pickState.pickedKind = "";
    this.deps.chainService.invalidate();
    this.deps.chainService.publish(true);
    this.publish();
  }

  openEndpointPicker(): void {
    const block = this.deps.blockFacts.current();
    if (!block || !this.deps.blockFacts.isEnd(block)) return;
    this.lined = null;
    this.replaced = null;
    this.picking = { endpoint: true };
    this.publish();
  }

  openPicker(tab: string): void {
    const block = this.deps.blockFacts.current();
    if (!block || !this.deps.blockFacts.isChain(block)) return;
    this.lined = null;
    this.replaced = null;
    if (this.deps.getLayout() !== "classicplus") this.picking = { block: true };
    setPickHome(block, tab, this.pickState, this.deps);
    this.publish();
  }

  closePicker(): void {
    this.lined = null;
    this.replaced = null;
    if (!this.picking) return;
    const place = this.picking.empty;
    this.picking = false;
    this.publish();
    if (place) this.deps.chainService.publish(true);
  }

  replaceLined(): void {
    if (this.lined && this.lined.route !== undefined) {
      const block = this.deps.blockFacts.current();
      if (block && sameBlock(this.lined, block)) this.replaceEndpoint(block, this.lined.route);
      return;
    }
    const block = this.deps.blockFacts.current();
    const item = buildLinedItem(this.lined, this.deps.server.state, this.catalog());
    if (!block || !item || !sameBlock(this.lined, block)) return;
    this.replaceWith(block, item, buildChoiceFacts(block, buildRoom(block, this.deps), item, this.deps));
  }

  settleAdding(): boolean {
    const picking = this.picking || {};
    const adding = picking.empty && picking.adding ? picking.adding : null;
    if (!adding) return false;
    const now = this.now();
    const on = this.deps.blockFacts.current();
    if (
      adding.picked
        ? !(sameBlock(on, adding.picked) || now > adding.picked.until)
        : !!this.deps.chainService.addFollow && now <= adding.until
    )
      return false;
    this.picking = false;
    this.deps.chainService.invalidate();
    return true;
  }

  settleReplaced(): void {
    if (!this.replaced || !this.deps.server.state) return;
    const state = this.deps.server.state;
    const block = state.blocks.find((entry) => sameBlock(entry, this.replaced as { dsp: number; id: string }));
    const now = this.deps.blockFacts.current();
    if (!block || !now || !sameBlock(now, this.replaced)) {
      this.replaced = null;
      return;
    }
    const holds =
      this.replaced.route !== undefined
        ? endpointNow(block) === this.replaced.route
        : this.replaced.symbol
          ? block.model === this.replaced.symbol
          : this.deps.blockFacts.isNam(block) && block.slot === this.replaced.slot;
    if (this.replaced.at === undefined) {
      if (holds) this.replaced.at = state.undoAt as number | undefined;
      else if (this.now() > this.replaced.until) this.replaced = null;
      return;
    }
    if (!holds || state.undoAt !== this.replaced.at) this.replaced = null;
  }

  clearAfterUndo(): void {
    this.replaced = null;
    this.lined = null;
  }

  clearTransient(): void {
    this.swapAsked = null;
    this.replaced = null;
  }

  clearBlockPickerIfClassicPlus(): void {
    if (this.picking && this.picking.block && this.deps.getLayout() === "classicplus") this.picking = false;
  }

  noteAddedPick(block: Block): void {
    if (this.picking && this.picking.empty && this.picking.adding) {
      this.picking.adding.picked = { dsp: block.dsp, id: block.id, until: this.now() + 2000 };
    }
  }

  clearEmptyPicker(): boolean {
    if (!(this.picking && this.picking.empty)) return false;
    this.picking = false;
    if (this.deps.server.catalog && this.deps.server.state) this.deps.chainService.publish(true);
    return true;
  }

  reconcile(): void {
    const state = this.deps.server.state;
    const current = this.deps.blockFacts.current();
    if (this.picking && this.picking.block && !(current && this.deps.blockFacts.isChain(current))) this.picking = false;
    const picking = this.picking;
    if (
      picking &&
      picking.empty &&
      !picking.adding &&
      state &&
      state.blocks.some(
        (block) =>
          block.dsp === picking.dsp &&
          /^block/.test(block.id) &&
          block.position === picking.place &&
          block.path === picking.lane,
      )
    )
      this.picking = false;
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private catalog(): CatalogWithLists {
    return (this.deps.server.catalog || {}) as CatalogWithLists;
  }

  private endpointRule(block: Block, choice: EndpointChoice, how: string): void {
    let mode = how;
    if (mode === "click" && this.choiceDouble(block, "e:" + choice.route)) mode = "double";
    if (choice.route === endpointNow(block)) {
      if (this.lined) {
        this.lined = null;
        this.redrawPick();
      }
      return;
    }
    if (mode === "click") {
      this.lined = { dsp: block.dsp, id: block.id, route: choice.route };
      this.replaced = null;
      this.redrawPick();
      return;
    }
    this.replaceEndpoint(block, choice.route);
  }

  private replaceEndpoint(block: Block, route: number): void {
    if (!Number.isInteger(route) || route === endpointNow(block)) return;
    this.replaced = {
      dsp: block.dsp,
      id: block.id,
      was: this.deps.blockFacts.endName(block) || "None",
      route,
      until: this.now() + 4000,
    };
    this.lined = null;
    const key = block.id.startsWith("input") ? "input" : "output";
    this.deps.historyService.noteStep(block, { [key]: endpointNow(block) ?? null }, { [key]: route });
    this.deps.ask("endpoint", { dsp: block.dsp, id: block.id, value: route });
    this.redrawPick();
  }

  blockView(block: Block): Record<string, unknown> | null {
    return buildBlockView(block, this.deps);
  }

  private buildPickerModel(block: Block): Record<string, unknown> {
    const s = choosePickChoices(block, this.pickState, this.deps);
    return buildPickerModel(
      block,
      s,
      {
        pickedCategory: this.pickState.pickedCategory,
        pickedTab: this.pickState.pickedTab,
        pickedKind: this.pickState.pickedKind,
        pickQuery: this.pickState.pickQuery,
        lined: this.lined,
        replaced: this.replaced,
      },
      this.deps,
    );
  }

  private buildInspectorModel(): Record<string, unknown> {
    const block = this.deps.blockFacts.current();
    const target = this.picking && this.picking.empty ? placeTargetOf(this.picking) : block;
    return buildInspectorModel({
      block,
      target,
      layout: this.deps.getLayout(),
      picking: this.picking,
      panelTab: this.panelTab,
      coming: this.deps.getComing(),
      ctx: this.deps,
      picker: (item) => this.buildPickerModel(item),
      endpoint: (item) => buildEndpointModel(item, { lined: this.lined, replaced: this.replaced }, this.deps),
    });
  }

  private pickModel(block: Block, item: InspectorPickItem): void {
    const symbol = item.symbol as string;
    const version = itemVersionOf(this.deps.blockFacts, item);
    const choice = version === null ? { symbol } : { symbol, stereo: version };
    if ((block as { isPlace?: boolean }).isPlace) {
      const model = this.catalog().models?.[symbol];
      this.startAdding(
        model ? String(model.name || "") : symbol,
        model && Array.isArray(model.pictures) ? model.pictures : [],
      );
      void this.deps.chainService.ask("add", { dsp: block.dsp, lane: block.lane, place: block.place, ...choice });
      this.publish();
    } else if (
      (symbol !== block.model || (version !== null && version !== this.deps.blockFacts.stereoBlock(block))) &&
      !workbenchSwapRepeat(this.swapAsked, block, choice, this.now())
    ) {
      this.swapAsked = { dsp: block.dsp, id: block.id, ...choice, at: this.now() };
      this.deps.ask("model", { dsp: block.dsp, id: block.id, ...choice });
    }
  }

  private pickCapture(block: Block, capture: CaptureFacts): void {
    if ((block as { isPlace?: boolean }).isPlace) {
      this.startAdding(String(capture.name || ""), this.deps.blockFacts.captureUrls(capture));
      void this.deps.chainService.ask("add", {
        dsp: block.dsp,
        lane: block.lane,
        place: block.place,
        slot: capture.slot,
      });
      this.publish();
    } else if (
      !(this.deps.blockFacts.isNam(block) && block.slot === capture.slot) &&
      !workbenchSwapRepeat(this.swapAsked, block, { slot: capture.slot as number }, this.now())
    ) {
      this.swapAsked = { dsp: block.dsp, id: block.id, slot: capture.slot as number, at: this.now() };
      this.deps.ask("capture", { dsp: block.dsp, id: block.id, slot: capture.slot });
    }
  }

  private startAdding(name: string, pics: string[]): void {
    const picking = this.picking || {};
    this.picking = {
      ...picking,
      adding: {
        name: String(name || "the block"),
        pics: pics || [],
        until: this.now() + WORKBENCH_ADD_SELECT_MS + 500,
        picked: null,
      },
    };
    if (this.addingTimer) clearTimeout(this.addingTimer);
    this.addingTimer = setTimeout(() => {
      if (this.settleAdding() && this.deps.server.catalog && this.deps.server.state) this.deps.render();
    }, WORKBENCH_ADD_SELECT_MS + 600);
  }

  private choiceDouble(block: Block, key: string): boolean {
    const next = workbenchSecondClick(this.choiceClicks, block.dsp + ":" + block.id + ":" + key, this.now());
    this.choiceClicks = next.last;
    return next.double;
  }

  private pickRule(block: Block, item: InspectorPickItem, how: string): void {
    if ((block as { isPlace?: boolean }).isPlace) {
      const facts = buildChoiceFacts(block, buildRoom(block, this.deps), item, this.deps) as {
        full?: boolean;
        name?: string;
        why?: string;
      };
      if (facts.full) {
        this.deps.toast(
          String(facts.name) +
            " does not fit: " +
            String(facts.why) +
            ". Remove or change a block on Path " +
            (block.dsp + 1) +
            " first.",
        );
        return;
      }
      if (item.symbol) this.pickModel(block, item);
      else this.pickCapture(block, item.capture as CaptureFacts);
      return;
    }
    let mode = how;
    if (mode === "click" && this.choiceDouble(block, choiceKeyOf(item, this.deps.blockFacts))) mode = "double";
    const facts = buildChoiceFacts(block, buildRoom(block, this.deps), item, this.deps) as {
      inUse?: boolean;
      full?: boolean;
    };
    if (facts.inUse) {
      if (this.lined) {
        this.lined = null;
        this.redrawPick();
      }
      return;
    }
    if (mode === "click") {
      if (isLinedItem(this.lined, block, item, this.deps.blockFacts)) return;
      this.lined = {
        dsp: block.dsp,
        id: block.id,
        symbol: item.symbol || null,
        stereo: item.symbol ? itemVersionOf(this.deps.blockFacts, item) : null,
        slot: item.capture ? item.capture.slot : null,
      };
      this.replaced = null;
      this.redrawPick();
      return;
    }
    this.replaceWith(block, item, buildChoiceFacts(block, buildRoom(block, this.deps), item, this.deps));
  }

  private replaceWith(block: Block, item: InspectorPickItem, facts: Record<string, unknown>): void {
    if (facts.full || facts.inUse) return;
    const version = item.symbol ? itemVersionOf(this.deps.blockFacts, item) : null;
    this.replaced = {
      dsp: block.dsp,
      id: block.id,
      was: this.deps.blockFacts.title(block),
      symbol: item.symbol || null,
      slot: item.capture ? item.capture.slot : null,
      until: this.now() + 4000,
    };
    this.deps.historyService.noteStep(
      block,
      item.symbol ? { model: block.model } : { model: block.model, slot: block.slot ?? null },
      item.symbol
        ? { model: item.symbol, ...(version === null ? {} : { stereo: version }) }
        : {
            model: this.deps.blockFacts.isNam(block) ? block.model : this.catalog().nam?.[0],
            slot: item.capture?.slot,
          },
    );
    this.lined = null;
    if (item.symbol) this.pickModel(block, item);
    else this.pickCapture(block, item.capture as CaptureFacts);
    this.redrawPick();
  }

  private redrawPick(): void {
    if (this.deps.server.catalog && this.deps.server.state) this.publish();
  }
}
