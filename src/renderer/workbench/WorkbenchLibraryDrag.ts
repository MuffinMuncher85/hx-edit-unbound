// Library drag-and-drop: finding the slot under the pointer and running the lift gesture.

import type { LibraryDragTarget, LibraryRow, LibraryService } from "./services/LibraryService";
import type { DrawerKind } from "./services/LayoutViewService";
import type { ChainService } from "./services/ChainService";
import type { DrawerLiftEvent } from "./WorkbenchFacadeTypes";
import type { LibraryDragModel } from "./models";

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

/** Reports whether two drop targets describe the same tile or slot. */
function sameTarget(a: LibraryDragTarget | null, b: LibraryDragTarget | null): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && a.dsp === b.dsp && a.id === b.id && a.lane === b.lane && a.place === b.place;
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
  setLibraryDrag: (drag: LibraryDragModel | null) => void;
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
  const { libraryService, chainService, setLibraryDrag } = deps;
  const start = { x: event.clientX, y: event.clientY };
  const info = libraryService.dragInfo(which, kind, capture);
  let active = false;
  let target: LibraryDragTarget | null = null;
  /** Implements the `move` operation. */
  const move = (e: PointerEvent): void => {
    if (!active) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 7) return;
      active = true;
    }
    const found = libraryDropTarget(kind, e.clientX, e.clientY, info.allowed);
    if (!sameTarget(found, target)) target = found;
    setLibraryDrag({ ...info, x: e.clientX, y: e.clientY, target });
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
    setLibraryDrag(null);
    libraryService.drop(kind, capture, target);
    chainService.publish(true);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
