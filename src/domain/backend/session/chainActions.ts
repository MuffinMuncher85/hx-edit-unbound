// Chain-shape demo actions: add/remove/move, routing, endpoints and split nodes.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { isWholeNumber } from "./bytes";
import { SPLIT_MODELS, JOIN_MODEL } from "./blockActions";
import { defaultValues } from "./demoState";
import type { DemoContext, SessionBlock } from "./types";

/** Checks whether the value is a DSP index. */
function isDsp(value: unknown): value is number {
  return value === 0 || value === 1;
}

/** Checks whether the value is a lane. */
function isLane(value: unknown): value is number {
  return value === 0 || value === 1;
}

/** Checks whether the value is a place. */
function isPlace(value: unknown): value is number {
  return isWholeNumber(value) && value >= 0 && value <= 7;
}

/** Checks whether the value is a gap. */
function isGap(value: unknown): value is number {
  return isWholeNumber(value) && value >= 0 && value <= 8;
}

/** Checks whether the value is a chain block. */
function isChainBlock(block: SessionBlock): boolean {
  return String(block.id).startsWith("block");
}

/** Adds the snapshot record. */
function addSnapshotRecord(ctx: DemoContext, block: SessionBlock): void {
  for (const records of ctx.snapshotValues) {
    records[ctx.identity(block)] = { enabled: true, values: defaultValues(ctx.catalog.models?.[block.model]) };
  }
}

/** Implements the `freeBlockId` helper in the chain actions module. */
function freeBlockId(ctx: DemoContext, dsp: number): string {
  const used = new Set(ctx.state.blocks.filter((block) => block.dsp === dsp).map((block) => block.id));
  for (let index = 0; index < 16; index += 1) {
    if (!used.has(`block${index}`)) return `block${index}`;
  }
  return "block15";
}

/** Adds the split join. */
function addSplitJoin(ctx: DemoContext, value: Record<string, unknown>, symbol: string): ServerMessage[] {
  const dsp = value.dsp;
  if (!isDsp(dsp)) return ctx.notice("Invalid DSP for this node.");
  const nodeId = SPLIT_MODELS.has(symbol) ? "split" : "join";
  const gap = value.place === undefined ? 0 : value.place;
  if (!isGap(gap)) return ctx.notice("Invalid split or mixer position (gap 0-8).");
  if (ctx.state.blocks.some((block) => block.id === nodeId && block.dsp === dsp)) {
    return ctx.notice(`This DSP already has a ${nodeId === "split" ? "split" : "mixer"}.`);
  }
  ctx.beginEdit();
  if (nodeId === "join" && !ctx.hasSplit(dsp)) addDefaultSplit(ctx, dsp);
  const node: SessionBlock = {
    dsp,
    id: nodeId,
    model: symbol,
    position: gap,
    path: 0,
    enabled: true,
    values: defaultValues(ctx.catalog.models?.[symbol]),
  };
  ctx.state.blocks.push(node);
  addSnapshotRecord(ctx, node);
  ctx.commitEdit();
  return ctx.messages();
}

/** Adds the default split. */
function addDefaultSplit(ctx: DemoContext, dsp: number): void {
  const symbol = "HD2_AppDSPFlowSplitY";
  if (!(symbol in (ctx.catalog.models ?? {}))) return;
  const node: SessionBlock = {
    dsp,
    id: "split",
    model: symbol,
    position: 0,
    path: 0,
    enabled: true,
    values: defaultValues(ctx.catalog.models?.[symbol]),
  };
  ctx.state.blocks.push(node);
  addSnapshotRecord(ctx, node);
}

/** Resolves the add symbol. */
function resolveAddSymbol(
  ctx: DemoContext,
  value: Record<string, unknown>,
  symbol: unknown,
  slot: unknown,
): string | null {
  if (
    (symbol === null || symbol === undefined) &&
    isWholeNumber(slot) &&
    ctx.state.captures.some((item) => item.slot === slot)
  ) {
    return (ctx.catalog.nam ?? [])[0] ?? "";
  }
  if (symbol === "HD2_ImpulseResponse1024" && isWholeNumber(slot) && ctx.state.irs.some((item) => item.slot === slot)) {
    return "HD2_ImpulseResponse1024";
  }
  if (typeof symbol !== "string" || !ctx.offeredModels().has(symbol)) return null;
  return symbol;
}

/** Adds the chain block. */
function addChainBlock(ctx: DemoContext, value: Record<string, unknown>, symbol: string): ServerMessage[] {
  const dsp = value.dsp;
  const lane = value.lane;
  const place = value.place;
  const slot = value.slot;
  if (!isDsp(dsp) || !isLane(lane) || !isPlace(place)) {
    return ctx.notice("Adding is not available for that position or model.");
  }
  if (lane === 1 && !ctx.hasSplit(dsp)) return ctx.notice("Add a Split first to create lane B.");
  if (!(symbol in (ctx.catalog.models ?? {}))) {
    return ctx.notice("That kind of block is not in the local catalog.");
  }
  const taken = ctx.state.blocks.some(
    (block) => isChainBlock(block) && block.dsp === dsp && (block.path ?? 0) === lane && block.position === place,
  );
  if (taken) return ctx.notice("That position is already taken.");
  const count = ctx.state.blocks.filter((block) => block.dsp === dsp && isChainBlock(block)).length;
  if (count >= 8) return ctx.notice("This demo chain already has eight blocks.");
  const block: SessionBlock = {
    dsp,
    id: freeBlockId(ctx, dsp),
    model: symbol,
    position: place,
    path: lane,
    enabled: true,
  };
  const version = ctx.stereoVersion(symbol, value);
  if (version !== null) block.stereo = version;
  if (isWholeNumber(slot)) block.slot = slot;
  if (ctx.dspCost(dsp, block) > 75) {
    return ctx.notice("That block would exceed the demo’s simulated DSP budget of 75 units.");
  }
  ctx.beginEdit();
  ctx.state.blocks.push(block);
  addSnapshotRecord(ctx, block);
  ctx.state.selected = { dsp, id: block.id };
  ctx.syncSelected();
  ctx.commitEdit();
  return ctx.messages();
}

/** Adds the action. */
export function addAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return ctx.notice("Invalid block position.");
  const symbol = value.symbol;
  if (typeof symbol === "string" && (SPLIT_MODELS.has(symbol) || symbol === JOIN_MODEL)) {
    return addSplitJoin(ctx, value, symbol);
  }
  if (!isDsp(value.dsp) || !isLane(value.lane) || !isPlace(value.place)) {
    return ctx.notice("Adding is not available for that position or model.");
  }
  if (value.lane === 1 && !ctx.hasSplit(value.dsp)) return ctx.notice("Add a Split first to create lane B.");
  const resolved = resolveAddSymbol(ctx, value, symbol, value.slot);
  if (resolved === null) return ctx.notice("Choose a catalog model or an available demo slot.");
  return addChainBlock(ctx, value, resolved);
}

/** Removes the action. */
export function removeAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const block = ctx.findBlock(value, true);
  if (!block) return ctx.notice("Only chain blocks can be removed.");
  ctx.beginEdit();
  const identity = ctx.identity(block);
  const dsp = block.dsp;
  ctx.state.blocks = ctx.state.blocks.filter((item) => item !== block);
  for (const records of ctx.snapshotValues) delete records[identity];
  const selected = ctx.state.selected;
  if (isRecord(selected) && selected.dsp === dsp && selected.id === block.id) {
    const next = ctx.state.blocks.find((item) => item.dsp === dsp && isChainBlock(item));
    ctx.state.selected = next ? { dsp, id: next.id } : null;
  }
  const hasLaneB = ctx.state.blocks.some((item) => item.dsp === dsp && item.path === 1 && isChainBlock(item));
  if (!hasLaneB) removeOrphans(ctx, dsp);
  ctx.commitEdit();
  return ctx.messages();
}

/** Removes the orphans. */
function removeOrphans(ctx: DemoContext, dsp: number): void {
  const orphans = ctx.state.blocks.filter((item) => item.dsp === dsp && (item.id === "split" || item.id === "join"));
  for (const orphan of orphans) {
    ctx.state.blocks = ctx.state.blocks.filter((item) => item !== orphan);
    for (const records of ctx.snapshotValues) delete records[ctx.identity(orphan)];
  }
}

/** Moves the action. */
export function moveAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const block = ctx.findBlock(value, true);
  if (!block || !isRecord(value)) return ctx.notice("The block to move was not found.");
  const dsp = "to" in value ? value.to : block.dsp;
  const lane = value.lane;
  const place = value.place;
  if (!isDsp(dsp) || !isLane(lane) || !isPlace(place)) {
    return ctx.notice("That move leaves the simulated area.");
  }
  if (lane === 1 && !ctx.hasSplit(dsp)) return ctx.notice("Add a Split first to create lane B.");
  const taken = ctx.state.blocks.some(
    (other) =>
      other !== block &&
      isChainBlock(other) &&
      other.dsp === dsp &&
      (other.path ?? 0) === lane &&
      other.position === place,
  );
  if (taken) return ctx.notice("That position is already taken.");
  const oldDsp = block.dsp;
  if (ctx.dspCost(dsp, undefined, block) > 75) {
    return ctx.notice("That move would exceed the demo’s simulated DSP budget of 75 units.");
  }
  ctx.beginEdit();
  moveBlockState(ctx, block, dsp, lane, place);
  if (isRecord(ctx.state.selected) && ctx.state.selected.dsp === oldDsp && ctx.state.selected.id === value.id) {
    ctx.state.selected = { dsp, id: block.id };
  }
  ctx.commitEdit();
  return ctx.messages();
}

/** Moves the block state. */
function moveBlockState(ctx: DemoContext, block: SessionBlock, dsp: number, lane: number, place: number): void {
  const oldIdentity = ctx.identity(block);
  block.dsp = dsp;
  block.path = lane;
  block.position = place;
  const duplicate = ctx.state.blocks.some((other) => other !== block && other.dsp === dsp && other.id === block.id);
  if (duplicate) block.id = freeBlockId(ctx, dsp);
  const newIdentity = ctx.identity(block);
  for (const records of ctx.snapshotValues) {
    const record = records[oldIdentity] ?? {
      enabled: block.enabled ?? true,
      values: defaultValues(ctx.catalog.models?.[block.model]),
    };
    delete records[oldIdentity];
    records[newIdentity] = record;
  }
}

/** Implements the `endpointAction` helper in the chain actions module. */
export function endpointAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const block = ctx.findBlock(value, false);
  if (!block || !isRecord(value) || !["inputA", "inputB", "outputA", "outputB"].includes(block.id)) {
    return ctx.notice("The demo input or output was not found.");
  }
  const kind = block.id.startsWith("input") ? "input" : "output";
  const route = value.value;
  const limit = (kind === "input" ? ctx.catalog.inputs : ctx.catalog.outputs)?.length ?? 0;
  if (!isWholeNumber(route) || route < 0 || route >= limit) {
    return ctx.notice("That route is not in the local HX Edit catalog.");
  }
  ctx.beginEdit();
  block[kind] = route;
  ctx.commitEdit();
  return ctx.messages();
}

/** Implements the `routeAction` helper in the chain actions module. */
export function routeAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return ctx.notice("Invalid demo route.");
  const dsp = value.dsp;
  const nodeId = value.id;
  if (!isDsp(dsp) || !["split", "join", "inputB", "outputB"].includes(String(nodeId))) {
    return ctx.notice("The routing node is not in the demo.");
  }
  const topology = [...(ctx.state.topology ?? ["A", "A"])];
  const word = dsp < topology.length ? (topology[dsp] ?? "A") : "A";
  if (!word.includes("B")) return ctx.notice("Add a parallel lane before changing this routing.");
  ctx.beginEdit();
  if (nodeId === "split") {
    ctx.state.blocks = ctx.state.blocks.filter((b) => !(b.dsp === dsp && b.id === "split"));
    if (!ctx.state.blocks.some((b) => b.dsp === dsp && b.id === "inputB")) {
      ctx.state.blocks.push({ dsp, id: "inputB", model: "HD2_In", position: 0, path: 1, enabled: true, input: 0 });
    }
  } else if (nodeId === "join") {
    ctx.state.blocks = ctx.state.blocks.filter((b) => !(b.dsp === dsp && b.id === "join"));
    if (!ctx.state.blocks.some((b) => b.dsp === dsp && b.id === "outputB")) {
      ctx.state.blocks.push({ dsp, id: "outputB", model: "HD2_Out", position: 9, path: 1, enabled: true, output: 0 });
    }
  } else if (nodeId === "inputB") {
    ctx.state.blocks = ctx.state.blocks.filter((b) => !(b.dsp === dsp && b.id === "inputB"));
    if (!ctx.state.blocks.some((b) => b.dsp === dsp && b.id === "split")) {
      ctx.state.blocks.push({ dsp, id: "split", model: "HD2_AppDSPFlowSplitY", position: 2, path: 0, enabled: true });
    }
  } else if (nodeId === "outputB") {
    ctx.state.blocks = ctx.state.blocks.filter((b) => !(b.dsp === dsp && b.id === "outputB"));
    if (!ctx.state.blocks.some((b) => b.dsp === dsp && b.id === "join")) {
      ctx.state.blocks.push({ dsp, id: "join", model: "HD2_AppDSPFlowJoin", position: 6, path: 0, enabled: true });
    }
  }
  ctx.refreshTopology();
  ctx.commitEdit();
  return ctx.messages();
}

/** Splits the type action. */
export function splitTypeAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return ctx.notice("Invalid splitType parameter.");
  const dsp = value.dsp;
  const symbol = value.symbol;
  if (!isDsp(dsp) || typeof symbol !== "string" || !SPLIT_MODELS.has(symbol)) {
    return ctx.notice("The split model is not in the catalog.");
  }
  const split = ctx.state.blocks.find((block) => block.dsp === dsp && block.id === "split");
  if (!split) return ctx.notice("There is no split on this DSP.");
  if (split.model === symbol) return ctx.messages();
  ctx.beginEdit();
  split.model = symbol;
  for (const records of ctx.snapshotValues) {
    records[ctx.identity(split)] = { enabled: true, values: defaultValues(ctx.catalog.models?.[symbol]) };
  }
  ctx.commitEdit();
  return ctx.messages();
}

/** Moves the split action. */
export function moveSplitAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return ctx.notice("Invalid moveSplit parameter.");
  const dsp = value.dsp;
  const nodeId = value.id;
  const place = value.place;
  if (!isDsp(dsp) || (nodeId !== "split" && nodeId !== "join") || !isGap(place)) {
    return ctx.notice("Invalid split or mixer position.");
  }
  const node = ctx.state.blocks.find((block) => block.dsp === dsp && block.id === nodeId);
  if (!node) return ctx.notice(`Node ${String(nodeId)} is not in this DSP.`);
  if (node.position === place) return ctx.messages();
  const splitPos =
    nodeId === "split"
      ? place
      : (ctx.state.blocks.find((block) => block.dsp === dsp && block.id === "split")?.position ?? 0);
  const joinPos =
    nodeId === "join"
      ? place
      : (ctx.state.blocks.find((block) => block.dsp === dsp && block.id === "join")?.position ?? 8);
  const bPlaces = ctx.state.blocks
    .filter((block) => block.dsp === dsp && block.path === 1 && isChainBlock(block))
    .map((block) => block.position);
  if (bPlaces.length > 0 && (splitPos > Math.min(...bPlaces) || joinPos < Math.max(...bPlaces) + 1)) {
    return ctx.notice("The split or mixer cannot straddle the lane B blocks.");
  }
  if (splitPos >= joinPos) return ctx.notice("The split must stay before the mixer.");
  ctx.beginEdit();
  node.position = place;
  ctx.commitEdit();
  return ctx.messages();
}
