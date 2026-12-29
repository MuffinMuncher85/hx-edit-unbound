// The blob-side routing helpers: split/mixer bodies, lane B readiness and the end-of-path routes.

import { BlobError, K_BODY, K_TYPE, TYPE_JOIN, TYPE_SPLIT, grid, isBlock } from "../helix/helixBlob";
import { asMap } from "../helix/wireMsgpack";
import type { WireMap } from "../helix/wireTypes";
import { JOIN_NODE, ROUTE_BRANCH, SPLIT_NODE } from "./liveModels";

export interface RoutingBodies {
  splitBody: WireMap;
  splitNode: WireMap;
  joinBody: WireMap;
  joinNode: WireMap;
  grid: unknown[];
}

/** Ensures the body. */
export function ensureBody(entry: unknown): WireMap {
  if (!(entry instanceof Map)) throw new BlobError("that path entry has no body");
  const body = asMap(entry.get(K_BODY));
  if (body) return body;
  const created = new Map<unknown, unknown>();
  entry.set(K_BODY, created);
  return created;
}

/** Ensures the lane body. */
export function ensureLaneBody(parent: WireMap, key: number): WireMap {
  const existing = asMap(parent.get(key));
  if (existing) return existing;
  const created = new Map<unknown, unknown>();
  parent.set(key, created);
  return created;
}

/** Ensures the node. */
function ensureNode(entries: unknown[], index: number, key: number, type: number): { body: WireMap; node: WireMap } {
  let entry = asMap(entries[index]);
  if (!entry) {
    entry = new Map<unknown, unknown>([
      [K_TYPE, type],
      [K_BODY, new Map()],
    ]);
    entries[index] = entry;
  }
  const body = ensureBody(entry);
  const node = ensureLaneBody(body, key);
  return { body, node };
}

/** Implements the `routingBodies` helper in the live blob write module. */
export function routingBodies(sections: WireMap, dsp: number): RoutingBodies {
  const entries = grid(sections, dsp);
  const split = ensureNode(entries, 10, SPLIT_NODE, TYPE_SPLIT);
  const join = ensureNode(entries, 19, JOIN_NODE, TYPE_JOIN);
  return { splitBody: split.body, splitNode: split.node, joinBody: join.body, joinNode: join.node, grid: entries };
}

/** Implements the `laneBHasBlock` helper in the live blob write module. */
export function laneBHasBlock(entries: readonly unknown[]): boolean {
  return entries.slice(11, 19).some((entry) => isBlock(entry));
}

/** Implements the `whole` helper in the live blob write module. */
function whole(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/** Implements the `laneBReady` helper in the live blob write module. */
export function laneBReady(sections: WireMap, dsp: number, place: number): void {
  const bodies = routingBodies(sections, dsp);
  const hasSplit = Boolean(bodies.splitBody.get(ROUTE_BRANCH));
  const hasJoin = Boolean(bodies.joinBody.get(ROUTE_BRANCH));
  if (!(hasSplit || hasJoin || laneBHasBlock(bodies.grid))) {
    openLaneB(bodies, place);
    return;
  }
  moveSplitForLaneB(bodies, hasSplit, place);
  moveJoinForLaneB(bodies, hasJoin, hasSplit, place);
}

/** Opens the lane b. */
function openLaneB(bodies: RoutingBodies, place: number): void {
  bodies.splitBody.set(ROUTE_BRANCH, true);
  bodies.joinBody.set(ROUTE_BRANCH, true);
  const splitPlace = Math.max(1, place);
  bodies.splitNode.set(13, splitPlace);
  bodies.joinNode.set(13, Math.max(place + 1, splitPlace + 1));
}

/** Moves the split for lane b. */
function moveSplitForLaneB(bodies: RoutingBodies, hasSplit: boolean, place: number): void {
  if (!hasSplit) return;
  const current = whole(bodies.splitNode.get(13));
  if (current === null || current > place) bodies.splitNode.set(13, Math.max(1, place));
}

/** Moves the join for lane b. */
function moveJoinForLaneB(bodies: RoutingBodies, hasJoin: boolean, hasSplit: boolean, place: number): void {
  if (!hasJoin) return;
  const current = whole(bodies.joinNode.get(13));
  if (current !== null && current >= place + 1) return;
  const splitPlace = hasSplit ? (whole(bodies.splitNode.get(13)) ?? 0) : 0;
  bodies.joinNode.set(13, Math.max(place + 1, splitPlace + 1));
}

/** Implements the `laneBEmpty` helper in the live blob write module. */
export function laneBEmpty(sections: WireMap, dsp: number): void {
  const bodies = routingBodies(sections, dsp);
  if (laneBHasBlock(bodies.grid)) return;
  if (!bodies.splitBody.get(ROUTE_BRANCH) && !bodies.joinBody.get(ROUTE_BRANCH)) return;
  bodies.splitBody.set(ROUTE_BRANCH, false);
  bodies.joinBody.set(ROUTE_BRANCH, false);
  bodies.splitNode.set(13, 0);
  bodies.joinNode.set(13, 0);
}
