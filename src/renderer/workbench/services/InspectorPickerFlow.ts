// The inspector picker's lifecycle: filter patches, opening/closing pickers and settling transient picks.

import { sameBlock } from "../../../domain/workbench";
import type { InspectorPickHost } from "./InspectorPickHost";
import { endpointNow } from "./InspectorLookups";
import { setPickHome } from "./InspectorModels";
import type { InspectorPickState } from "./InspectorModels";
import type { CatalogWithLists } from "./InspectorTypes";

export interface InspectorPickFilterPatch {
  category?: string;
  captures?: boolean;
  tab?: string;
  kind?: string;
  query?: string;
}

/** Applies the pick filter. */
export function applyPickFilter(state: InspectorPickState, patch: InspectorPickFilterPatch | null | undefined): void {
  if (!patch) return;
  if (patch.category !== undefined) {
    state.pickedCategory = state.lastCategory = patch.category;
    state.pickedTab = "";
    state.pickedKind = "";
    state.pickQuery = "";
  }
  if (patch.captures) {
    state.pickedCategory = "";
    state.pickedTab = "all";
    state.pickedKind = "";
    state.pickQuery = "";
  }
  if (patch.tab !== undefined) {
    state.pickedTab = patch.tab;
    state.pickQuery = "";
  }
  if (patch.kind !== undefined) {
    state.pickedKind = patch.kind;
    state.pickQuery = "";
  }
  if (patch.query !== undefined) state.pickQuery = String(patch.query || "");
}

/** Opens the place picker. */
export function openPlacePicker(host: InspectorPickHost, dsp: number, lane: number, place: number): void {
  if (host.picking && host.picking.adding) host.deps.chainService.addFollow = null;
  host.picking = { empty: true, dsp, lane, place };
  const lists = ((host.deps.server.catalog || {}) as CatalogWithLists).lists || [];
  host.pickState.pickedCategory = host.pickState.lastCategory || lists[0]?.name || "";
  host.pickState.pickedTab = "";
  host.pickState.pickedKind = "";
  host.deps.chainService.invalidate();
  host.deps.chainService.publish(true);
  host.publish();
}

/** Opens the endpoint picker. */
export function openEndpointPicker(host: InspectorPickHost): void {
  const block = host.deps.blockFacts.current();
  if (!block || !host.deps.blockFacts.isEnd(block)) return;
  host.lined = null;
  host.replaced = null;
  host.picking = { endpoint: true };
  host.publish();
}

/** Opens the picker. */
export function openPicker(host: InspectorPickHost, tab: string): void {
  const block = host.deps.blockFacts.current();
  if (!block || !host.deps.blockFacts.isChain(block)) return;
  host.lined = null;
  host.replaced = null;
  if (host.deps.getLayout() !== "classicplus") host.picking = { block: true };
  setPickHome(block, tab, host.pickState, host.deps);
  host.publish();
}

/** Closes the picker. */
export function closePicker(host: InspectorPickHost): void {
  host.lined = null;
  host.replaced = null;
  if (!host.picking) return;
  const place = host.picking.empty;
  host.picking = false;
  host.publish();
  if (place) host.deps.chainService.publish(true);
}

/** Implements the `settleAdding` helper in the inspector picker flow module. */
export function settleAdding(host: InspectorPickHost): boolean {
  const picking = host.picking || {};
  const adding = picking.empty && picking.adding ? picking.adding : null;
  if (!adding) return false;
  const now = host.now();
  const on = host.deps.blockFacts.current();
  if (
    adding.picked
      ? !(sameBlock(on, adding.picked) || now > adding.picked.until)
      : !!host.deps.chainService.addFollow && now <= adding.until
  )
    return false;
  host.picking = false;
  host.deps.chainService.invalidate();
  return true;
}

/** Implements the `settleReplaced` helper in the inspector picker flow module. */
export function settleReplaced(host: InspectorPickHost): void {
  if (!host.replaced || !host.deps.server.state) return;
  const state = host.deps.server.state;
  const block = state.blocks.find((entry) => sameBlock(entry, host.replaced as { dsp: number; id: string }));
  const now = host.deps.blockFacts.current();
  if (!block || !now || !sameBlock(now, host.replaced)) {
    host.replaced = null;
    return;
  }
  const replaced = host.replaced;
  const holds =
    replaced.route !== undefined
      ? endpointNow(block) === replaced.route
      : replaced.symbol
        ? block.model === replaced.symbol
        : host.deps.blockFacts.isNam(block) && block.slot === replaced.slot;
  if (replaced.at === undefined) {
    if (holds) {
      replaced.at = state.undoAt as number | undefined;
      return;
    }
    if (host.now() > replaced.until) host.replaced = null;
    return;
  }
  if (!holds || state.undoAt !== replaced.at) host.replaced = null;
}

/** Implements the `reconcilePicking` helper in the inspector picker flow module. */
export function reconcilePicking(host: InspectorPickHost): void {
  const state = host.deps.server.state;
  const current = host.deps.blockFacts.current();
  if (host.picking && host.picking.block && !(current && host.deps.blockFacts.isChain(current))) host.picking = false;
  const picking = host.picking;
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
    host.picking = false;
}
