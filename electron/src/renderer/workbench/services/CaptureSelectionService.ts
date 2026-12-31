// Pure capture multi-selection state for the library: single, additive and range clicks operate on the rows that
// were actually shown, so filters can never widen a destructive or Floor action to hidden captures.

export interface CaptureSelectionModifiers {
  additive?: boolean;
  range?: boolean;
}

/** Tracks the selected capture ids and the anchor a range click extends from. */
export class CaptureSelectionService {
  private selected = new Set<string>();
  private anchor: string | null = null;

  /** Returns the selected ids that are still visible, in display order. */
  ids(visibleIds: readonly string[]): string[] {
    return visibleIds.filter((id) => this.selected.has(id));
  }

  /** Applies a click on one shown row, including platform additive and range gestures. */
  click(visibleIds: readonly string[], id: string, modifiers: CaptureSelectionModifiers = {}): void {
    if (!visibleIds.includes(id)) return;
    if (modifiers.range) return this.range(visibleIds, id, modifiers.additive === true);
    if (!modifiers.additive) {
      this.selected = new Set([id]);
      this.anchor = id;
      return;
    }
    if (this.selected.has(id)) {
      this.selected.delete(id);
      if (this.anchor === id) this.anchor = this.ids(visibleIds).at(-1) ?? null;
    } else {
      this.selected.add(id);
      this.anchor = id;
    }
  }

  /** Selects every row currently offered by the view. */
  selectAll(visibleIds: readonly string[]): void {
    this.selected = new Set(visibleIds);
    this.anchor = visibleIds[0] ?? null;
  }

  /** Drops selections that are no longer shown and repairs the range anchor. */
  prune(visibleIds: readonly string[]): void {
    const visible = new Set(visibleIds);
    for (const id of [...this.selected]) if (!visible.has(id)) this.selected.delete(id);
    if (this.anchor && !visible.has(this.anchor)) this.anchor = null;
  }

  /** Clears the selection after a completed action or when the user leaves the capture list. */
  clear(): void {
    this.selected.clear();
    this.anchor = null;
  }

  /** Extends from the anchor through the clicked row; additive keeps the rows that were already picked. */
  private range(visibleIds: readonly string[], id: string, additive: boolean): void {
    const anchor = this.anchor;
    if (!anchor || !visibleIds.includes(anchor)) {
      this.selected = new Set([id]);
      this.anchor = id;
      return;
    }
    const from = visibleIds.indexOf(anchor);
    const to = visibleIds.indexOf(id);
    const start = Math.min(from, to);
    const end = Math.max(from, to);
    if (!additive) this.selected.clear();
    for (const item of visibleIds.slice(start, end + 1)) this.selected.add(item);
  }
}
