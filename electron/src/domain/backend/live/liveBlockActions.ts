// The live session's block edits: parameters, bypass, models, add/remove/move and capture slots.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import {
  BLOCKS_PER_LANE,
  K_BODY_MODEL,
  K_MODEL_ID,
  blockModel,
  blockValues,
  emptySlot,
  grid,
  isBlock,
  newBlock,
  setBlockEnabled,
  setBlockValue,
} from "../helix/helixBlob";
import { clone } from "../session/bytes";
import { stateMessage } from "../session/messages";
import type { SessionBlock } from "../session/types";
import { entryOf, gridIndexOf } from "./liveBlobRead";
import { acceptControlChange } from "./liveControlSync";
import { ensureBody, ensureLaneBody, laneBEmpty, laneBReady } from "./liveBlobWrite";
import { blockValuesFor, kindOf, newModelValues, parametersOf, symbolOf, variantId, variantOf } from "./liveModels";
import { paramUnitValue, rememberSnapshotValue } from "./liveParamValue";
import { LiveError, type LiveHost } from "./liveTypes";
import { liveNamPlacementBlocker } from "./liveNamBlocks";

/** Checks whether two values refer to the same selection. */
function sameSelection(host: LiveHost, block: SessionBlock): boolean {
  const selected = host.state.selected;
  return selected !== null && selected !== undefined && selected.dsp === block.dsp && selected.id === block.id;
}

/** Sets the block value action. */
export function setBlockValueAction(host: LiveHost, block: SessionBlock, request: unknown): ServerMessage[] {
  if (!isRecord(request)) return host.notice("That parameter is not on this model.");
  const key = request.key;
  const value = request.value;
  const phase = request.phase;
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) return host.notice("That block is not in the unit’s preset.");
  if (typeof key !== "string") return host.notice("That parameter is not on this model.");
  const previous = host.blob;
  try {
    applyValueKey(host, block, entry, key, value);
  } catch (error) {
    if (!(error instanceof LiveError)) throw error;
    return host.notice(error.message);
  }
  if (acceptControlChange(host, block, key, value, typeof phase === "string" ? phase : null, previous)) {
    host.refresh();
    return host.messages();
  }
  if (phase === null || phase === undefined || phase === "single" || phase === "end") {
    host.commitBlob(phase === "end" ? undefined : previous);
    host.refresh();
    return host.messages();
  }
  host.refresh();
  return [stateMessage(clone(host.state))];
}

/** Applies the value key. */
export function applyValueKey(
  host: LiveHost,
  block: SessionBlock,
  entry: Map<unknown, unknown>,
  key: string,
  value: unknown,
): void {
  const model = host.catalog.models?.[block.model] ?? {};
  if (key === "@enabled") {
    if (
      !model.bypass ||
      typeof value !== "boolean" ||
      String(block.id).startsWith("input") ||
      String(block.id).startsWith("output")
    )
      throw new LiveError("Bypass is not available for this block.");
    setBlockEnabled(entry, value);
    block.enabled = value;
    rememberSnapshotValue(host, block, key, null, value);
    block.values ??= {};
    block.values[key] = value;
    return;
  }
  if (key === "@stereo") {
    if (!model.stereo || typeof value !== "boolean") {
      throw new LiveError("There is no Mono/Stereo choice for this model.");
    }
    const modelId = variantId(host.models, block.model, value);
    if (modelId === null) throw new LiveError("The unit has no such version of this model.");
    const body = ensureBody(entry);
    const modelBody = ensureLaneBody(body, K_BODY_MODEL);
    modelBody.set(K_MODEL_ID, modelId);
    block.stereo = value;
    block.values ??= {};
    block.values[key] = value;
    return;
  }
  const typed = paramUnitValue(host, block, key, value);
  const names = parametersOf(host.models, blockModel(entry));
  const values = blockValues(entry);
  while (values.length <= typed.index) values.push(typed.index >= names.length ? false : 0.0);
  setBlockValue(entry, typed.index, typed.value);
  rememberSnapshotValue(host, block, key, typed.index, typed.value);
  block.values ??= {};
  block.values[key] = typed.value;
}

/** Implements the `modelBlockAction` helper in the live block actions module. */
export function modelBlockAction(host: LiveHost, block: SessionBlock, value: unknown): ServerMessage[] {
  const symbol = isRecord(value) && typeof value.symbol === "string" ? value.symbol : null;
  const models = host.catalog.models ?? {};
  if (!symbol || !Object.prototype.hasOwnProperty.call(models, symbol)) {
    return host.notice("The model is not in the local HX Edit catalog.");
  }
  const kind = kindOf(host.models, symbol);
  if (kind === null) return host.notice("Changing a block to that model is not supported yet in the live session.");
  const stereo = isRecord(value) && typeof value.stereo === "boolean" ? value.stereo : false;
  const modelId = variantId(host.models, symbol, stereo);
  if (modelId === null || symbolOf(host.models, modelId) === "") {
    return host.notice("The unit has no such model.");
  }
  const namRule = liveNamPlacementBlocker(host.state.blocks, new Set(Object.keys(models)), symbol, block.dsp, block.id);
  if (namRule) return host.notice(namRule);
  const entry = entryOf(host.sections, block);
  const index = gridIndexOf(block);
  if (!(entry instanceof Map) || index === null || !String(block.id).startsWith("block")) {
    return host.notice("Only a block in the chain can change its model.");
  }
  const values = newModelValues(host.models, modelId, symbol);
  if (values === null) return host.notice("The live session cannot place that model yet.");
  const previous = host.blob;
  const replacement = newBlock(modelId, kind, values, block.enabled ?? true);
  grid(host.sections, block.dsp)[index] = replacement;
  block.model = symbol;
  delete block.stereo;
  const stereoVariant = variantOf(symbolOf(host.models, modelId)).stereo;
  if (stereoVariant !== null) block.stereo = stereoVariant;
  block.values = blockValuesFor(host.models, modelId, replacement);
  host.state.selected = { dsp: block.dsp, id: block.id };
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Removes the block action. */
export function removeBlockAction(host: LiveHost, block: SessionBlock): ServerMessage[] {
  if (!String(block.id).startsWith("block")) return host.notice("Only a block in the chain can be removed.");
  if (block.model === "HD2_AmpNAMEngine") {
    return host.notice("The NAM Full engine belongs to its Full block and cannot be removed on its own.");
  }
  const index = gridIndexOf(block);
  if (index === null) return host.notice("That block is not in the unit’s preset.");
  const entries = grid(host.sections, block.dsp);
  if (!isBlock(entries[index])) return host.notice("That block is not in the unit’s preset.");
  const previous = host.blob;
  entries[index] = emptySlot();
  if (block.path === 1) laneBEmpty(host.sections, block.dsp);
  host.state.blocks = host.deviceBlocks();
  if (sameSelection(host, block)) host.state.selected = null;
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

interface AddPlace {
  dsp: number;
  lane: number;
  place: number;
  symbol: string;
  stereo: boolean;
}

/** Implements the `targetPlace` helper in the live block actions module. */
function targetPlace(value: unknown): AddPlace | null {
  if (!isRecord(value)) return null;
  const dsp = value.dsp;
  const lane = value.lane ?? value.path ?? 0;
  const place = value.place ?? value.position;
  const symbol = value.symbol;
  if ((dsp !== 0 && dsp !== 1) || typeof symbol !== "string") return null;
  if (typeof lane !== "number" || !Number.isInteger(lane) || (lane !== 0 && lane !== 1)) return null;
  if (typeof place !== "number" || !Number.isInteger(place) || place < 0 || place >= BLOCKS_PER_LANE) return null;
  return { dsp, lane, place, symbol, stereo: typeof value.stereo === "boolean" ? value.stereo : false };
}

/** Adds the block action. */
export function addBlockAction(host: LiveHost, value: unknown): ServerMessage[] {
  const place = targetPlace(value);
  if (!place || !Object.prototype.hasOwnProperty.call(host.catalog.models ?? {}, place.symbol)) {
    return host.notice("The model or the place is not available.");
  }
  return addAt(host, place);
}

/** Adds the at. */
function addAt(host: LiveHost, place: AddPlace): ServerMessage[] {
  const kind = kindOf(host.models, place.symbol);
  if (kind === null) return host.notice("The live session cannot place that model yet.");
  const modelId = variantId(host.models, place.symbol, place.stereo);
  if (modelId === null || symbolOf(host.models, modelId) === "") return host.notice("The unit has no such model.");
  const values = newModelValues(host.models, modelId, place.symbol);
  if (values === null) return host.notice("The live session cannot place that model yet.");
  const entries = grid(host.sections, place.dsp);
  const index = placeIndex(place.lane, place.place);
  if (isBlock(entries[index])) return host.notice("That place is taken: pick an empty place in the chain.");
  const namRule = liveNamPlacementBlocker(
    host.state.blocks,
    new Set(Object.keys(host.catalog.models ?? {})),
    place.symbol,
    place.dsp,
  );
  if (namRule) return host.notice(namRule);
  const previous = host.blob;
  if (place.lane === 1) laneBReady(host.sections, place.dsp, place.place);
  entries[index] = newBlock(modelId, kind, values, true);
  selectPlacedBlock(host, place);
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Checks that a move target is one of the chain's two lanes and in-range places. */
function validMovePlace(lane: unknown, place: unknown): boolean {
  return (
    typeof lane === "number" &&
    typeof place === "number" &&
    Number.isInteger(lane) &&
    Number.isInteger(place) &&
    (lane === 0 || lane === 1) &&
    place >= 0 &&
    place < BLOCKS_PER_LANE
  );
}

/** Implements the `placeIndex` helper in the live block actions module. */
function placeIndex(lane: number, place: number): number {
  return lane === 0 ? 1 + place : 11 + place;
}

/** Applies the Full rules to a block before it moves to another place. */
function liveMoveNamRule(host: LiveHost, block: SessionBlock): string | null {
  return liveNamPlacementBlocker(
    host.state.blocks,
    new Set(Object.keys(host.catalog.models ?? {})),
    block.model,
    block.dsp,
    block.id,
  );
}

/** Selects the placed block. */
function selectPlacedBlock(host: LiveHost, place: AddPlace): void {
  host.state.blocks = host.deviceBlocks();
  host.state.selected = {
    dsp: place.dsp,
    id: `block${place.lane * BLOCKS_PER_LANE + place.place}`,
  };
}

/** Moves the block action. */
export function moveBlockAction(host: LiveHost, value: unknown): ServerMessage[] {
  const block = host.findBlock(value);
  const lane = isRecord(value) ? value.lane : undefined;
  const place = isRecord(value) ? value.place : undefined;
  if (!block || !String(block.id).startsWith("block")) return host.notice("The block is not in the unit’s preset.");
  if (!validMovePlace(lane, place)) {
    return host.notice("There is no such place in the chain.");
  }
  const moveLane = lane as number;
  const movePlace = place as number;
  const source = gridIndexOf(block),
    target = placeIndex(moveLane, movePlace);
  if (source === null) return host.notice("The block is not in the unit’s preset.");
  if (source === target) return host.messages();
  const entries = grid(host.sections, block.dsp);
  if (isBlock(entries[target])) return host.notice("That place is taken: pick an empty place in the chain.");
  const namRule = liveMoveNamRule(host, block);
  if (namRule) return host.notice(namRule);
  const previous = host.blob;
  const wasLaneB = block.path === 1;
  if (moveLane === 1) laneBReady(host.sections, block.dsp, movePlace);
  entries[target] = entries[source];
  entries[source] = emptySlot();
  if (wasLaneB && moveLane === 0) laneBEmpty(host.sections, block.dsp);
  host.state.blocks = host.deviceBlocks();
  host.state.selected = { dsp: block.dsp, id: `block${moveLane * BLOCKS_PER_LANE + movePlace}` };
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Implements the `putCaptureAction` helper in the live block actions module. */
export function putCaptureAction(host: LiveHost, block: SessionBlock, slot: unknown, symbol?: string): ServerMessage[] {
  if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 1 || slot > 128) {
    return host.notice("Invalid capture slot.");
  }
  if (!String(block.id ?? "").startsWith("block")) {
    return host.notice("Only a block in the chain can take a capture.");
  }
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) return host.notice("That block is not in the unit’s preset.");
  const previous = host.blob;
  if (symbol && symbol !== block.model) {
    const replacement = capturedModel(host, block, symbol);
    if (typeof replacement === "string") return host.notice(replacement);
  }
  return setCaptureSlot(host, block, slot, symbol, previous);
}

/** Returns the captured model. */
function capturedModel(host: LiveHost, block: SessionBlock, symbol: string): true | string {
  if (!Object.prototype.hasOwnProperty.call(host.catalog.models ?? {}, symbol)) {
    return "The model is not in the local HX Edit catalog.";
  }
  const kind = kindOf(host.models, symbol);
  if (kind === null) return "The live session cannot place that model yet.";
  const modelId = variantId(host.models, symbol, false);
  if (modelId === null || symbolOf(host.models, modelId) === "") return "The unit has no such model.";
  const values = newModelValues(host.models, modelId, symbol);
  if (values === null) return "The live session cannot place that model yet.";
  const index = gridIndexOf(block);
  if (index === null) return "That block is not in the unit’s preset.";
  grid(host.sections, block.dsp)[index] = newBlock(modelId, kind, values, block.enabled ?? true);
  return true;
}

/** Sets the capture slot. */
function setCaptureSlot(
  host: LiveHost,
  block: SessionBlock,
  slot: number,
  symbol: string | undefined,
  previous: Uint8Array,
): ServerMessage[] {
  const entry = entryOf(host.sections, block);
  if (!isBlock(entry)) return host.notice("That place is empty.");
  try {
    setBlockValue(entry, 0, slot);
  } catch {
    return host.notice("This block has no capture knob to set.");
  }
  block.values ??= {};
  const names = parametersOf(host.models, blockModel(entry));
  const first = names[0];
  if (first !== undefined) block.values[first] = slot;
  block.slot = slot;
  if (symbol) {
    block.model = symbol;
    delete block.stereo;
  }
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}
