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
import type { InspectorBlockView, InspectorModel } from "../models";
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

  /** Initializes the InspectorService instance and its dependencies. */
  constructor(readonly deps: InspectorServiceDeps) {}

  /** Checks the `hasLined` condition. */
  hasLined(): boolean {
    return !!this.lined;
  }

  /** Implements the `publish` operation. */
  publish(): void {
    this.deps.setInspector(this.buildInspectorModel());
  }

  /** Sets the panel tab. */
  setPanelTab(name: string): void {
    this.panelTab = name;
    this.publish();
  }

  /** Sets the pick filter. */
  setPickFilter(patch: InspectorPickFilterPatch | null | undefined): void {
    if (!patch) return;
    applyPickFilter(this.pickState, patch);
    this.publish();
  }

  /** Implements the `pick` operation. */
  pick(item: unknown, how?: string): void {
    const block = this.picking && this.picking.empty ? placeTargetOf(this.picking) : this.deps.blockFacts.current();
    if (block && item) pickRule(this, block, item as InspectorPickItem, how || "click");
  }

  /** Implements the `endpoint` helper in the inspector service module. */
  endpoint(choice: unknown, how?: string): void {
    const block = this.deps.blockFacts.current();
    if (block && choice) endpointRule(this, block, choice as EndpointChoice, how || "click");
  }

  /** Chooses the endpoint. */
  chooseEndpoint(route: number): void {
    const block = this.deps.blockFacts.current();
    if (block) replaceEndpoint(this, block, route);
  }

  /** Removes the block. */
  removeBlock(block: Block): void {
    if (!block || !this.deps.blockFacts.isChain(block)) return;
    this.deps.chainService.ask("remove", { dsp: block.dsp, id: block.id });
    if (this.picking) this.closePicker();
  }

  /** Opens the place picker. */
  openPlacePicker(dsp: number, lane: number, place: number): void {
    openPlacePickerFlow(this, dsp, lane, place);
  }

  /** Opens the endpoint picker. */
  openEndpointPicker(): void {
    openEndpointPickerFlow(this);
  }

  /** Opens the picker. */
  openPicker(tab: string): void {
    openPickerFlow(this, tab);
  }

  /** Closes the picker. */
  closePicker(): void {
    closePickerFlow(this);
  }

  /** Implements the `replaceLined` helper in the inspector service module. */
  replaceLined(): void {
    replaceLinedFlow(this);
  }

  /** Implements the `settleAdding` helper in the inspector service module. */
  settleAdding(): boolean {
    return settleAddingFlow(this);
  }

  /** Implements the `settleReplaced` helper in the inspector service module. */
  settleReplaced(): void {
    settleReplacedFlow(this);
  }

  /** Clears the after undo. */
  clearAfterUndo(): void {
    this.replaced = null;
    this.lined = null;
  }

  /** Clears the transient. */
  clearTransient(): void {
    this.swapAsked = null;
    this.replaced = null;
  }

  /** Clears the block picker if classic plus. */
  clearBlockPickerIfClassicPlus(): void {
    if (this.picking && this.picking.block && this.deps.getLayout() === "classicplus") this.picking = false;
  }

  /** Implements the `noteAddedPick` helper in the inspector service module. */
  noteAddedPick(block: Block): void {
    if (this.picking && this.picking.empty && this.picking.adding) {
      this.picking.adding.picked = { dsp: block.dsp, id: block.id, until: this.now() + 2000 };
    }
  }

  /** Clears the empty picker. */
  clearEmptyPicker(): boolean {
    if (!(this.picking && this.picking.empty)) return false;
    this.picking = false;
    if (this.deps.server.catalog && this.deps.server.state) this.deps.chainService.publish(true);
    return true;
  }

  /** Implements the `reconcile` helper in the inspector service module. */
  reconcile(): void {
    reconcilePicking(this);
  }

  /** Implements the `now` helper in the inspector service module. */
  now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /** Returns the block view. */
  blockView(block: Block): InspectorBlockView | null {
    return buildBlockView(block, this.deps);
  }

  /** Builds the picker model. */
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

  /** Builds the inspector model. */
  private buildInspectorModel(): InspectorModel {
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
      /** Implements the `picker` helper in the inspector service module. */
      picker: (item) => this.buildPickerModel(item),
      /** Implements the `endpoint` helper in the inspector service module. */
      endpoint: (item) => buildEndpointModel(item, { lined: this.lined, replaced: this.replaced }, this.deps),
    });
  }

  /** Implements the `redrawPick` helper in the inspector service module. */
  redrawPick(): void {
    if (this.deps.server.catalog && this.deps.server.state) this.publish();
  }
}
