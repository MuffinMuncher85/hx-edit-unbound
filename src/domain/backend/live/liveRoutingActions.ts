// The live session's routing edits: endpoint routes, lane B split/mixer and split model changes.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { BLOCKS_PER_LANE, BlobError, K_COUNT, K_COUNT_SHORT, K_VALUES, grid } from "../helix/helixBlob";
import { asMap } from "../helix/wireMsgpack";
import type { SessionBlock } from "../session/types";
import { routeInput, routeOutput, topologyWord } from "./liveBlobRead";
import { ensureBody, ensureLaneBody, routingBodies } from "./liveBlobWrite";
import {
  ENTRY_VALUES,
  INPUT_ROUTE,
  JOIN_OUTPUT,
  OUTPUT_ROUTE,
  ROUTE_BRANCH,
  SPLIT_INPUT,
  SPLIT_SYMBOLS,
  newModelValues,
  symbolOf,
} from "./liveModels";
import type { LiveHost } from "./liveTypes";

/** Implements the `endpointAction` helper in the live routing actions module. */
export function endpointAction(host: LiveHost, value: unknown): ServerMessage[] {
  const block = isRecord(value) ? host.findBlock(value, false) : null;
  const id = block?.id;
  if (!block || (id !== "inputA" && id !== "inputB" && id !== "outputA" && id !== "outputB")) {
    return host.notice("The unit’s input or output was not found.");
  }
  const route = isRecord(value) ? value.value : undefined;
  const kind = id.startsWith("input") ? "input" : "output";
  const limit = (kind === "input" ? host.catalog.inputs : host.catalog.outputs)?.length ?? 0;
  if (typeof route !== "number" || !Number.isInteger(route) || route < 0 || route >= limit) {
    return host.notice("That route is not in the local HX Edit catalog.");
  }
  if (block[kind] === route) return host.messages();
  const previous = host.blob;
  const bodies = routingBodies(host.sections, block.dsp);
  setEndpointRoute(host, block, id, route, bodies);
  block[kind] = route;
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Sets the endpoint route. */
function setEndpointRoute(
  host: LiveHost,
  block: SessionBlock,
  id: "inputA" | "inputB" | "outputA" | "outputB",
  route: number,
  bodies: ReturnType<typeof routingBodies>,
): void {
  if (id === "inputA") {
    ensureBody(bodies.grid[0]).set(INPUT_ROUTE, route);
    return;
  }
  if (id === "outputA") {
    ensureBody(bodies.grid[9]).set(OUTPUT_ROUTE, route);
    return;
  }
  if (id === "inputB") {
    ensureLaneBody(bodies.splitBody, SPLIT_INPUT).set(INPUT_ROUTE, route);
    return;
  }
  ensureLaneBody(bodies.joinBody, JOIN_OUTPUT).set(OUTPUT_ROUTE, route);
  void host;
  void block;
}

/** Implements the `routeAction` helper in the live routing actions module. */
export function routeAction(host: LiveHost, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return host.notice("Invalid routing request.");
  const dsp = value.dsp;
  const ident = value.id;
  if (
    (dsp !== 0 && dsp !== 1) ||
    (ident !== "split" && ident !== "join" && ident !== "inputB" && ident !== "outputB")
  ) {
    return host.notice("The routing node is not in the unit’s preset.");
  }
  const word = topologyWord(host.sections, dsp);
  if (!word.includes("B")) return host.notice("Add a parallel lane before changing this routing.");
  if (routeUnchanged(word, ident)) return host.messages();
  const bodies = routingBodies(host.sections, dsp);
  const previous = host.blob;
  applyRoute(host, dsp, ident, bodies);
  host.state.blocks = host.deviceBlocks();
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Implements the `routeUnchanged` helper in the live routing actions module. */
function routeUnchanged(word: string, ident: string): boolean {
  if (ident === "split") return !word.startsWith("S");
  if (ident === "inputB") return word.startsWith("S");
  if (ident === "join") return !word.endsWith("J");
  return word.endsWith("J");
}

/** Applies the route. */
function applyRoute(host: LiveHost, dsp: number, ident: string, bodies: ReturnType<typeof routingBodies>): void {
  if (ident === "split") {
    bodies.splitBody.set(ROUTE_BRANCH, false);
    bodies.splitNode.set(13, 0);
    const laneInput = ensureLaneBody(bodies.splitBody, SPLIT_INPUT);
    if (routeInput(laneInput) !== 0) return;
    let fallback = routeInput(ensureBody(bodies.grid[0]));
    if (fallback === 0 && !fedFromPath1(host.sections, dsp)) fallback = 1;
    if (fallback) laneInput.set(INPUT_ROUTE, fallback);
    return;
  }
  if (ident === "inputB") {
    bodies.splitBody.set(ROUTE_BRANCH, true);
    bodies.splitNode.set(13, 1);
    return;
  }
  if (ident === "join") {
    bodies.joinBody.set(ROUTE_BRANCH, false);
    bodies.joinNode.set(13, 0);
    const laneOutput = ensureLaneBody(bodies.joinBody, JOIN_OUTPUT);
    if (routeOutput(laneOutput) === 0) {
      laneOutput.set(OUTPUT_ROUTE, routeOutput(ensureBody(bodies.grid[9])) || 1);
    }
    return;
  }
  bodies.joinBody.set(ROUTE_BRANCH, true);
  bodies.joinNode.set(13, BLOCKS_PER_LANE);
}

/** Implements the `fedFromPath1` helper in the live routing actions module. */
function fedFromPath1(sections: Parameters<typeof grid>[0], dsp: number): boolean {
  if (dsp !== 1) return false;
  try {
    const first = ensureBody(grid(sections, 0)[9]);
    return [2, 3, 4].includes(routeOutput(first));
  } catch (error) {
    if (error instanceof BlobError) return false;
    throw error;
  }
}

/** Splits the type action. */
export function splitTypeAction(host: LiveHost, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return host.notice("Invalid splitType parameter.");
  const dsp = value.dsp;
  const symbol = value.symbol;
  if (
    (dsp !== 0 && dsp !== 1) ||
    typeof symbol !== "string" ||
    !(SPLIT_SYMBOLS as readonly string[]).includes(symbol)
  ) {
    return host.notice("The split model is not in the catalog.");
  }
  const block = host.state.blocks.find((item) => item.dsp === dsp && item.id === "split");
  if (!block || !topologyWord(host.sections, dsp).startsWith("S")) {
    return host.notice("There is no split on this DSP.");
  }
  if (block.model === symbol) return host.messages();
  const modelId = host.models.bySymbol.get(symbol);
  if (modelId === undefined || symbolOf(host.models, modelId) !== symbol) {
    return host.notice("The unit has no such split model.");
  }
  const values = newModelValues(host.models, modelId, symbol);
  if (values === null) return host.notice("The live session cannot place that split model yet.");
  const previous = host.blob;
  const bodies = routingBodies(host.sections, dsp);
  bodies.splitNode.set(8, modelId);
  const bundle = asMap(bodies.splitNode.get(ENTRY_VALUES)) ?? new Map();
  bundle.set(K_COUNT, values.length);
  bundle.set(K_COUNT_SHORT, values.length);
  bundle.set(K_VALUES, values);
  bodies.splitNode.set(ENTRY_VALUES, bundle);
  host.state.blocks = host.deviceBlocks();
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Moves the split action. */
export function moveSplitAction(host: LiveHost, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return host.notice("Invalid moveSplit parameter.");
  const dsp = value.dsp;
  const ident = value.id;
  const place = value.place;
  if (
    (dsp !== 0 && dsp !== 1) ||
    (ident !== "split" && ident !== "join") ||
    typeof place !== "number" ||
    !Number.isInteger(place) ||
    place < 0 ||
    place > BLOCKS_PER_LANE
  ) {
    return host.notice("Invalid split or mixer position.");
  }
  if (ident === "split" && place === 0) return host.notice("The split must sit at gap 1 or later.");
  const word = topologyWord(host.sections, dsp);
  if ((ident === "split" && !word.startsWith("S")) || (ident === "join" && !word.endsWith("J"))) {
    return host.notice(`Node ${ident} is not in this DSP.`);
  }
  const node = host.state.blocks.find((item) => item.dsp === dsp && item.id === ident);
  if (!node) return host.notice(`Node ${ident} is not in this DSP.`);
  if (node.position === place) return host.messages();
  const split = host.state.blocks.find((item) => item.dsp === dsp && item.id === "split");
  const join = host.state.blocks.find((item) => item.dsp === dsp && item.id === "join");
  const splitPos = ident === "split" ? place : word.startsWith("S") && split ? split.position : 0;
  const joinPos = ident === "join" ? place : word.endsWith("J") && join ? join.position : BLOCKS_PER_LANE;
  const laneB = host.state.blocks
    .filter((item) => item.dsp === dsp && item.path === 1 && String(item.id).startsWith("block"))
    .map((item) => item.position);
  if (laneB.length > 0 && (splitPos > Math.min(...laneB) || joinPos < Math.max(...laneB) + 1)) {
    return host.notice("The split or mixer cannot straddle the lane B blocks.");
  }
  if (splitPos >= joinPos) return host.notice("The split must stay before the mixer.");
  const previous = host.blob;
  const bodies = routingBodies(host.sections, dsp);
  const nodeBody = ident === "split" ? bodies.splitNode : bodies.joinNode;
  nodeBody.set(13, place);
  node.position = place;
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}
