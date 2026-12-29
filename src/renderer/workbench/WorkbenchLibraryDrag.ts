// Library drag-and-drop: finding the slot under the pointer and running the lift gesture.

import type { LibraryDragTarget, LibraryRow, LibraryService } from "./services/LibraryService";
import type { DrawerKind } from "./services/LayoutViewService";
import type { ChainService } from "./services/ChainService";
import type { DispatchFn, DrawerLiftEvent } from "./WorkbenchFacadeTypes";

/** Implements the `slotTarget` helper in the workbench library drag module. */
function slotTarget(near: HTMLElement, allowed: number[]): LibraryDragTarget | null {
  if (near.classList.contains("tile")) return { kind: "tile", dsp: Number(near.dataset.dsp), id: near.dataset.id };
  if (!allowed.includes(Number(near.dataset.dsp))) return null;
  return {
    kind: "slot",
    dsp: Number(near.dataset.dsp),
    lane: Number(near.dataset.lane),
    place: Number(near.dataset.place),
  };
}

/** Implements the `libraryDropTarget` helper in the workbench library drag module. */
export function libraryDropTarget(
  kind: { tile: string },
  x: number,
  y: number,
  allowed: number[],
): LibraryDragTarget | null {
  const board = document.getElementById("board");
  if (!board) return null;
  const under = document.elementFromPoint(x, y) as HTMLElement | null;
  const near = under
    ? ((under.closest(".tile." + kind.tile) || under.closest(".slot.spot")) as HTMLElement | null)
    : null;
  if (near && near.style.visibility === "hidden") return null;
  if (near) return slotTarget(near, allowed);
  let best = Infinity;
  let bestSlot: { dsp: number; lane: number; place: number } | null = null;
  for (const slot of Array.from(board.querySelectorAll<HTMLElement>(".slot.spot"))) {
    if (slot.style.visibility === "hidden" || !allowed.includes(Number(slot.dataset.dsp))) continue;
    const r = slot.getBoundingClientRect();
    const dx = Math.abs(x - (r.left + r.width / 2));
    const dy = Math.abs(y - (r.top + r.height / 2));
    if (dx < 44 && dy < 44 && dx * dx + dy * dy < best) {
      best = dx * dx + dy * dy;
      bestSlot = { dsp: Number(slot.dataset.dsp), lane: Number(slot.dataset.lane), place: Number(slot.dataset.place) };
    }
  }
  return bestSlot ? { kind: "slot", ...bestSlot } : null;
}

export interface LibraryLiftDeps {
  libraryService: LibraryService;
  chainService: ChainService;
  dispatch: DispatchFn | null;
}

/** Implements the `liftLibrary` helper in the workbench library drag module. */
export function liftLibrary(
  event: DrawerLiftEvent,
  which: string,
  kind: DrawerKind | undefined,
  capture: LibraryRow,
  deps: LibraryLiftDeps,
): void {
  if (!kind || event.button !== 0 || event.ctrlKey) return;
  const { libraryService, chainService, dispatch } = deps;
  const start = { x: event.clientX, y: event.clientY };
  const info = libraryService.dragInfo(which, kind, capture) as { allowed: number[] } & Record<string, unknown>;
  let active = false;
  let target: LibraryDragTarget | null = null;
  /** Implements the `move` operation. */
  const move = (e: PointerEvent): void => {
    if (!active) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 7) return;
      active = true;
    }
    target = libraryDropTarget(kind, e.clientX, e.clientY, info.allowed);
    dispatch?.({ type: "ui", patch: { libraryDrag: { ...info, x: e.clientX, y: e.clientY, target } } });
  };
  /** Implements the `up` helper in the workbench library drag module. */
  const up = (): void => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    if (!active) {
      libraryService.put(kind, capture);
      return;
    }
    dispatch?.({ type: "ui", patch: { libraryDrag: null } });
    libraryService.drop(kind, capture, target);
    chainService.publish(true);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
