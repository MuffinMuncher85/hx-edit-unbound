// React hook that manages pointer drag sessions for Workbench chain blocks and split/join nodes.

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { workbenchNearestSlot } from "../../../domain/workbench/index";
import type { ChainBlock } from "../../../domain/workbench/index";

export interface ChainDragTarget {
  dsp: number;
  lane: number;
  place: number;
}

interface DropSlot {
  dsp: number;
  lane: number;
  place: number;
  x: number;
  y: number;
}

interface DragPayload {
  block?: ChainBlock;
  tile?: HTMLElement | null;
  pictures?: string[];
  tint?: number[];
  which?: string;
  dsp?: number;
  id?: string;
  grid?: HTMLElement | null;
  gaps?: number[];
}

interface BlockDrag {
  kind: "block";
  block: ChainBlock;
  pictures: string[];
  tint: number[];
  x: number;
  y: number;
  grabX: number;
  grabY: number;
  target: ChainDragTarget | null;
}

interface NodeDrag {
  kind: "node";
  which: string;
  dsp: number;
}

export type ChainDragState = BlockDrag | NodeDrag;

interface DragSession {
  kind: "block" | "node";
  payload: DragPayload;
  startX: number;
  startY: number;
  active: boolean;
  target: ChainDragTarget | null;
  grabX: number;
  grabY: number;
  move: (event: PointerEvent) => void;
  up: (event: PointerEvent) => void;
}

/** Implements the `targetOf` helper in the use chain drag module. */
function targetOf(slot: HTMLElement | null): ChainDragTarget | null {
  if (!slot || slot.dataset.place === undefined) return null;
  return { dsp: Number(slot.dataset.dsp), lane: Number(slot.dataset.lane), place: Number(slot.dataset.place) };
}

// A slot under the pointer, or the nearest one within reach: the places are small dots while a block is dragged.
function dropTargetAt(x: number, y: number): ChainDragTarget | null {
  const under = document.elementFromPoint(x, y);
  const direct = under?.closest(".slot.spot");
  if (direct) return targetOf(direct as HTMLElement);
  const board = document.getElementById("board");
  if (!board) return null;
  const slots: DropSlot[] = [...board.querySelectorAll<HTMLElement>(".slot.spot")]
    .filter((slot) => slot.style.visibility !== "hidden")
    .map((slot) => {
      const box = slot.getBoundingClientRect();
      const target = targetOf(slot);
      return {
        dsp: target?.dsp ?? 0,
        lane: target?.lane ?? 0,
        place: target?.place ?? 0,
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      };
    });
  return workbenchNearestSlot(slots, x, y);
}

export interface ChainDragOptions {
  onMove?: (block: ChainBlock, target: ChainDragTarget) => void;
  onMoveNode?: (dsp: number, id: string, gap: number) => void;
}

export interface BlockDragSource {
  block: ChainBlock;
  pictures: string[];
  tint: number[];
}

/** Implements the `movedEnough` helper in the use chain drag module. */
function movedEnough(kind: "block" | "node", e: PointerEvent, startX: number, startY: number): boolean {
  if (kind === "block") return Math.hypot(e.clientX - startX, e.clientY - startY) >= 7;
  return Math.abs(e.clientX - startX) >= 5;
}

/** Implements the `dropNodeOnGrid` helper in the use chain drag module. */
function dropNodeOnGrid(e: PointerEvent, payload: DragPayload, onMoveNode: ChainDragOptions["onMoveNode"]): void {
  const { dsp, id, grid, gaps } = payload;
  if (!grid || !gaps || !gaps.length || dsp === undefined || !id || !onMoveNode) return;
  const box = grid.getBoundingClientRect();
  const step = Number(grid.dataset.step) || box.width / 8;
  const x = e.clientX - box.left;
  const gap = gaps.reduce(
    (best, candidate) => (Math.abs(candidate * step - x) < Math.abs(best * step - x) ? candidate : best),
    gaps[0] ?? 0,
  );
  onMoveNode(dsp, id, gap);
}

// Pointer dragging for the Workbench signal chain: a block to any place, or the split / mixer
// along lane A. The hook owns the transient drag state; a drop is reported by its callbacks.
export function useChainDrag({ onMove, onMoveNode }: ChainDragOptions) {
  const [drag, setDrag] = useState<ChainDragState | null>(null);
  const session = useRef<DragSession | null>(null);
  const justDragged = useRef(false);
  const latest = useRef<ChainDragOptions>({});
  latest.current = { onMove, onMoveNode };

  /** Implements the `cleanup` helper in the use chain drag module. */
  const cleanup = (): void => {
    const s = session.current;
    if (!s) return;
    removeEventListener("pointermove", s.move);
    removeEventListener("pointerup", s.up);
    removeEventListener("pointercancel", s.up);
    session.current = null;
  };
  useEffect(() => cleanup, []);

  /** Implements the `start` operation. */
  const start = (
    event: { button: number; clientX: number; clientY: number },
    kind: "block" | "node",
    payload: DragPayload,
  ): void => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const s: DragSession = {
      kind,
      payload,
      startX,
      startY,
      active: false,
      target: null,
      grabX: 0,
      grabY: 0,
      /** Implements the `move` operation. */
      move: () => {},
      /** Implements the `up` helper in the use chain drag module. */
      up: () => {},
    };
    /** Implements the `move` operation. */
    const move = (e: PointerEvent): void => {
      if (!s.active) {
        if (!movedEnough(kind, e, startX, startY)) return;
        s.active = true;
        s.grabX =
          kind === "block"
            ? Math.max(0, Math.min(92, startX - (s.payload.tile?.getBoundingClientRect().left || startX)))
            : 0;
        s.grabY =
          kind === "block"
            ? Math.max(0, Math.min(92, startY - (s.payload.tile?.getBoundingClientRect().top || startY)))
            : 0;
      }
      if (kind === "block") {
        const target = dropTargetAt(e.clientX, e.clientY);
        s.target = target;
        if (s.payload.block) {
          setDrag({
            kind: "block",
            block: s.payload.block,
            pictures: s.payload.pictures || [],
            tint: s.payload.tint || [],
            x: e.clientX,
            y: e.clientY,
            grabX: s.grabX,
            grabY: s.grabY,
            target,
          });
        }
      } else {
        setDrag({ kind: "node", which: s.payload.which || "", dsp: s.payload.dsp ?? 0 });
      }
    };
    /** Implements the `up` helper in the use chain drag module. */
    const up = (e: PointerEvent): void => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      session.current = null;
      setDrag(null);
      if (!s.active) return;
      justDragged.current = true;
      setTimeout(() => {
        justDragged.current = false;
      }, 0);
      if (kind === "block") {
        if (s.target && s.payload.block && latest.current.onMove) latest.current.onMove(s.payload.block, s.target);
      } else {
        dropNodeOnGrid(e, s.payload, latest.current.onMoveNode);
      }
    };
    s.move = move;
    s.up = up;
    session.current = s;
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };

  /** Implements the `beginBlock` helper in the use chain drag module. */
  const beginBlock = (event: ReactPointerEvent<HTMLElement>, source: BlockDragSource): void => {
    start(event, "block", {
      block: source.block,
      pictures: source.pictures,
      tint: source.tint,
      tile: event.currentTarget,
    });
  };
  /** Implements the `beginNode` helper in the use chain drag module. */
  const beginNode = (
    event: ReactPointerEvent<HTMLElement>,
    p: { dsp: number; split?: { gaps?: unknown } | null; join?: { gaps?: unknown } | null },
    which: "split" | "join",
  ): void => {
    const grid = event.currentTarget.closest(".grid8") as HTMLElement | null;
    const block = which === "split" ? p.split : p.join;
    const gaps = block && Array.isArray(block.gaps) ? (block.gaps as number[]) : [];
    start(event, "node", { dsp: p.dsp, id: which, grid, gaps, which });
  };
  return { drag, beginBlock, beginNode, justDragged };
}
