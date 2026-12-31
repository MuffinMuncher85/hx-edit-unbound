// Inspector pick rules: click/double-click selection, endpoint swaps and the optimistic replace feedback.

import { sameBlock, workbenchSecondClick } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { CaptureFacts } from "./BlockFactsService";
import { buildChoiceFacts } from "./InspectorChoiceFacts";
import type { InspectorPickHost } from "./InspectorPickHost";
import { buildLinedItem, buildRoom, choiceKey, endpointNow, isLinedItem, itemVersion } from "./InspectorLookups";
import { pickCapture, pickModel, replaceWith } from "./InspectorPickCommands";
import type { CatalogWithLists, EndpointChoice, InspectorPickItem } from "./InspectorTypes";

/** Implements the `choiceDouble` helper in the inspector pick rules module. */
function choiceDouble(host: InspectorPickHost, block: Block, key: string): boolean {
  const next = workbenchSecondClick(host.choiceClicks, block.dsp + ":" + block.id + ":" + key, host.now());
  host.choiceClicks = next.last;
  return next.double;
}

/** Implements the `endpointRule` helper in the inspector pick rules module. */
export function endpointRule(host: InspectorPickHost, block: Block, choice: EndpointChoice, how: string): void {
  let mode = how;
  if (mode === "click" && choiceDouble(host, block, "e:" + choice.route)) mode = "double";
  if (choice.route === endpointNow(block)) {
    if (host.lined) {
      host.lined = null;
      host.redrawPick();
    }
    return;
  }
  if (mode === "click") {
    host.lined = { dsp: block.dsp, id: block.id, route: choice.route };
    host.replaced = null;
    host.redrawPick();
    return;
  }
  replaceEndpoint(host, block, choice.route);
}

/** Implements the `replaceEndpoint` helper in the inspector pick rules module. */
export function replaceEndpoint(host: InspectorPickHost, block: Block, route: number): void {
  if (!Number.isInteger(route) || route === endpointNow(block)) return;
  host.replaced = {
    dsp: block.dsp,
    id: block.id,
    was: host.deps.blockFacts.endName(block) || "None",
    route,
    until: host.now() + 4000,
  };
  host.lined = null;
  const key = block.id.startsWith("input") ? "input" : "output";
  host.deps.historyService.noteStep(block, { [key]: endpointNow(block) ?? null }, { [key]: route });
  host.deps.ask("endpoint", { dsp: block.dsp, id: block.id, value: route });
  host.redrawPick();
}

/** Picks the placed. */
function pickPlaced(host: InspectorPickHost, block: Block, item: InspectorPickItem): void {
  const facts = buildChoiceFacts(block, buildRoom(block, host.deps), item, host.deps) as {
    full?: boolean;
    name?: string;
    why?: string;
  };
  if (facts.full) {
    host.deps.toast(
      String(facts.name) +
        " does not fit: " +
        String(facts.why) +
        ". Remove or change a block on Path " +
        (block.dsp + 1) +
        " first.",
    );
    return;
  }
  if (item.symbol) pickModel(host, block, item);
  else pickCapture(host, block, item.capture as CaptureFacts);
}

/** Picks the lined click. */
function pickLinedClick(host: InspectorPickHost, block: Block, item: InspectorPickItem): void {
  if (isLinedItem(host.lined, block, item, host.deps.blockFacts)) return;
  host.lined = {
    dsp: block.dsp,
    id: block.id,
    symbol: item.symbol || null,
    stereo: item.symbol ? itemVersion(host.deps.blockFacts, item) : null,
    slot: item.capture ? item.capture.slot : null,
  };
  host.replaced = null;
  host.redrawPick();
}

/** Picks the rule. */
export function pickRule(host: InspectorPickHost, block: Block, item: InspectorPickItem, how: string): void {
  if ((block as { isPlace?: boolean }).isPlace) {
    pickPlaced(host, block, item);
    return;
  }
  let mode = how;
  if (mode === "click" && choiceDouble(host, block, choiceKey(item, host.deps.blockFacts))) mode = "double";
  const facts = buildChoiceFacts(block, buildRoom(block, host.deps), item, host.deps) as {
    inUse?: boolean;
    full?: boolean;
  };
  if (facts.inUse) {
    if (host.lined) {
      host.lined = null;
      host.redrawPick();
    }
    return;
  }
  if (mode === "click") {
    pickLinedClick(host, block, item);
    return;
  }
  replaceWith(host, block, item, buildChoiceFacts(block, buildRoom(block, host.deps), item, host.deps));
}

/** Implements the `replaceLined` helper in the inspector pick rules module. */
export function replaceLined(host: InspectorPickHost): void {
  if (host.lined && host.lined.route !== undefined) {
    const block = host.deps.blockFacts.current();
    if (block && sameBlock(host.lined, block)) replaceEndpoint(host, block, host.lined.route);
    return;
  }
  const block = host.deps.blockFacts.current();
  const item = buildLinedItem(host.lined, host.deps.server.state, (host.deps.server.catalog || {}) as CatalogWithLists);
  if (!block || !item || !sameBlock(host.lined, block)) return;
  replaceWith(host, block, item, buildChoiceFacts(block, buildRoom(block, host.deps), item, host.deps));
}
