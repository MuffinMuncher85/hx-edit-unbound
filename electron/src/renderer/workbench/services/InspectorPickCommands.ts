// The inspector's picker commands: adding a picker target and sending model/capture asks optimistically.

import { WORKBENCH_ADD_SELECT_MS, workbenchSwapRepeat } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { CaptureFacts } from "./BlockFactsService";
import type { InspectorPickHost } from "./InspectorPickHost";
import type { CatalogWithLists, InspectorPickItem } from "./InspectorTypes";
import { itemVersion } from "./InspectorLookups";

/** Picks the model. */
export function pickModel(host: InspectorPickHost, block: Block, item: InspectorPickItem): void {
  const symbol = item.symbol as string;
  const version = itemVersion(host.deps.blockFacts, item);
  const choice = version === null ? { symbol } : { symbol, stereo: version };
  if ((block as { isPlace?: boolean }).isPlace) {
    const catalog = (host.deps.server.catalog || {}) as CatalogWithLists;
    const model = catalog.models?.[symbol];
    startAdding(
      host,
      model ? String(model.name || "") : symbol,
      model && Array.isArray(model.pictures) ? model.pictures : [],
    );
    void host.deps.chainService.ask("add", { dsp: block.dsp, lane: block.lane, place: block.place, ...choice });
    host.publish();
    return;
  }
  if (
    (symbol !== block.model || (version !== null && version !== host.deps.blockFacts.stereoBlock(block))) &&
    !workbenchSwapRepeat(host.swapAsked, block, choice, host.now())
  ) {
    host.swapAsked = { dsp: block.dsp, id: block.id, ...choice, at: host.now() };
    host.deps.ask("model", { dsp: block.dsp, id: block.id, ...choice });
  }
}

/** Picks the capture. */
export function pickCapture(host: InspectorPickHost, block: Block, capture: CaptureFacts): void {
  if ((block as { isPlace?: boolean }).isPlace) {
    startAdding(host, String(capture.name || ""), host.deps.blockFacts.captureUrls(capture));
    void host.deps.chainService.ask("add", {
      dsp: block.dsp,
      lane: block.lane,
      place: block.place,
      slot: capture.slot,
    });
    host.publish();
    return;
  }
  if (
    !(host.deps.blockFacts.isNam(block) && block.slot === capture.slot) &&
    !workbenchSwapRepeat(host.swapAsked, block, { slot: capture.slot as number }, host.now())
  ) {
    host.swapAsked = { dsp: block.dsp, id: block.id, slot: capture.slot as number, at: host.now() };
    host.deps.ask("capture", { dsp: block.dsp, id: block.id, slot: capture.slot });
  }
}

/** Starts the adding. */
function startAdding(host: InspectorPickHost, name: string, pics: string[]): void {
  const picking = host.picking || {};
  host.picking = {
    ...picking,
    adding: {
      name: String(name || "the block"),
      pics: pics || [],
      until: host.now() + WORKBENCH_ADD_SELECT_MS + 500,
      picked: null,
    },
  };
  if (host.addingTimer) clearTimeout(host.addingTimer);
  host.addingTimer = setTimeout(() => {
    if (host.settleAdding() && host.deps.server.catalog && host.deps.server.state) host.deps.render();
  }, WORKBENCH_ADD_SELECT_MS + 600);
}

/** Implements the `replaceWith` helper in the inspector pick commands module. */
export function replaceWith(
  host: InspectorPickHost,
  block: Block,
  item: InspectorPickItem,
  facts: Record<string, unknown>,
): void {
  if (facts.full || facts.inUse) return;
  const version = item.symbol ? itemVersion(host.deps.blockFacts, item) : null;
  host.replaced = {
    dsp: block.dsp,
    id: block.id,
    was: host.deps.blockFacts.title(block),
    symbol: item.symbol || null,
    slot: item.capture ? item.capture.slot : null,
    until: host.now() + 4000,
  };
  host.deps.historyService.noteStep(
    block,
    item.symbol ? { model: block.model } : { model: block.model, slot: block.slot ?? null },
    item.symbol
      ? { model: item.symbol, ...(version === null ? {} : { stereo: version }) }
      : {
          model: host.deps.blockFacts.isNam(block)
            ? block.model
            : ((host.deps.server.catalog || {}) as CatalogWithLists).nam?.[0],
          slot: item.capture?.slot,
        },
  );
  host.lined = null;
  if (item.symbol) pickModel(host, block, item);
  else pickCapture(host, block, item.capture as CaptureFacts);
  host.redrawPick();
}
