// Signal-chain board chrome: the icons it draws with and the geometry of its eight-place paths.

const X0 = 74;

export const BOARD_JACK =
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16h8"/><rect x="12" y="12" width="10" height="8" rx="2"/><path d="M22 14.5h4.5M22 17.5h4.5"/><path d="M4 16c0-6 4-9 9-9"/></svg>';
export const BOARD_SPLIT =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8h4l4-4h4M6 8l4 4h4"/></svg>';
export const BOARD_MIX =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 8h-4L6 4H2M10 8l-4 4H2"/></svg>';
export const BOARD_FLOOR =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="6" width="16" height="9" rx="1.5"/><circle cx="6" cy="12" r="1"/><circle cx="10" cy="12" r="1"/><circle cx="14" cy="12" r="1"/><path d="M5 8.5h6"/></svg>';
export const BOARD_PIN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6z"/><path d="M12 15v5"/></svg>';

export interface BoardGeometry {
  width: number;
  end: number;
  step: number;
  tile: number;
  px(k: number): number;
  gap(k: number): number;
}

/** Implements the `boardGeometry` helper in the workbench board chrome module. */
export function boardGeometry(width: number): BoardGeometry {
  const end = Math.max(X0 + 8 * 90, width - 74),
    step = (end - X0) / 8,
    tile = Math.min(105, step - 18);
  return {
    width,
    end,
    step,
    tile,
    /** Converts a chain slot index to its pixel x-coordinate. */
    px: (k) => X0 + step * k + (step - tile) / 2,
    /** Returns the pixel x-coordinate of the gap before a chain slot. */
    gap: (k) => X0 + step * k,
  };
}
