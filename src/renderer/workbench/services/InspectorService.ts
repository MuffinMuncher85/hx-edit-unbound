// The Workbench inspector: the selected block's view, the model/capture picker, the endpoint chooser and the click
// rule (line one up, replace on the second click or Enter), plus the replace feedback shown before HX Edit answers.

import type { ClickTrack } from "../../../domain/workbench/chain/selection";
import type { Block } from "../../../shared/types/preset";
import type { InspectorPickHost } from "./InspectorPickHost";
import {
  applyPickFilter,
  closePicker as closePickerFlow,
  openEndpointPicker as openEndpointPickerFlow,
  openPlacePicker as openPlacePickerFlow,
  openPicker as openPickerFlow,
  reconcilePicking,
  settleAdding as settleAddingFlow,
  settleReplaced as settleReplacedFlow,
} from "./InspectorPickerFlow";
import type { InspectorPickFilterPatch } from "./InspectorPickerFlow";
import { endpointRule, pickRule, replaceEndpoint, replaceLined as replaceLinedFlow } from "./InspectorPickRules";
import {
  buildBlockView,
  buildEndpointModel,
  buildInspectorModel as buildInspectorViewModel,
  buildPickerModel as buildPickerViewModel,
  choosePickChoices,
  placeTargetOf,
} from "./InspectorViewModels";
import type { InspectorPickState } from "./InspectorViewModels";
import type {
  EndpointChoice,
  InspectorPickItem,
  InspectorPicking,
  InspectorServiceDeps,
  Lined,
  Replaced,
  SwapAsked,
} from "./InspectorTypes";

export class InspectorService implements InspectorPickHost {
  picking: InspectorPicking | false = false;
  readonly snapHeld = new Map<string, unknown>();
  pickState: InspectorPickState = {
    pickedCategory: "",
    pickedTab: "",
    pickedKind: "",
    pickQuery: "",
    lastCategory: "",
  };
  swapAsked: SwapAsked | null = null;
  addingTimer: ReturnType<typeof setTimeout> | null = null;
  lined: Lined | null = null;
  replaced: Replaced | null = null;
  choiceClicks: ClickTrack | null = null;
  private panelTab = "controls";

  constructor(readonly deps: InspectorServiceDeps) {}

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

  setPickFilter(patch: InspectorPickFilterPatch | null | undefined): void {
    if (!patch) return;
    applyPickFilter(this.pickState, patch);
    this.publish();
  }

  pick(item: unknown, how?: string): void {
    const block = this.picking && this.picking.empty ? placeTargetOf(this.picking) : this.deps.blockFacts.current();
    if (block && item) pickRule(this, block, item as InspectorPickItem, how || "click");
  }

  endpoint(choice: unknown, how?: string): void {
    const block = this.deps.blockFacts.current();
    if (block && choice) endpointRule(this, block, choice as EndpointChoice, how || "click");
  }

  chooseEndpoint(route: number): void {
    const block = this.deps.blockFacts.current();
    if (block) replaceEndpoint(this, block, route);
  }

  removeBlock(block: Block): void {
    if (!block || !this.deps.blockFacts.isChain(block)) return;
    this.deps.chainService.ask("remove", { dsp: block.dsp, id: block.id });
    if (this.picking) this.closePicker();
  }

  openPlacePicker(dsp: number, lane: number, place: number): void {
    openPlacePickerFlow(this, dsp, lane, place);
  }

  openEndpointPicker(): void {
    openEndpointPickerFlow(this);
  }

  openPicker(tab: string): void {
    openPickerFlow(this, tab);
  }

  closePicker(): void {
    closePickerFlow(this);
  }

  replaceLined(): void {
    replaceLinedFlow(this);
  }

  settleAdding(): boolean {
    return settleAddingFlow(this);
  }

  settleReplaced(): void {
    settleReplacedFlow(this);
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
    reconcilePicking(this);
  }

  now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  blockView(block: Block): Record<string, unknown> | null {
    return buildBlockView(block, this.deps);
  }

  private buildPickerModel(block: Block): Record<string, unknown> {
    const s = choosePickChoices(block, this.pickState, this.deps);
    return buildPickerViewModel(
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
    return buildInspectorViewModel({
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

  redrawPick(): void {
    if (this.deps.server.catalog && this.deps.server.state) this.publish();
  }
}
