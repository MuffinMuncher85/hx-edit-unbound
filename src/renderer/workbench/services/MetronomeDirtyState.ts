// Tracks a confirmed metronome change as unsaved even though it adds no undo entry. The mark belongs to one loaded
// preset and is cleared only by that preset's confirmed save route, never by an ordinary undo or another control.

/** One loaded preset's confirmed-but-unsaved metronome state. */
export class MetronomeDirtyState {
  private key: string | null = null;

  /** Marks the loaded preset key as edited after a confirmed metronome change. */
  markConfirmed(presetKey: string): void {
    if (presetKey) this.key = presetKey;
  }

  /** Clears the mark when a save of that same preset is confirmed. */
  confirmSave(presetKey: string): void {
    if (this.key === presetKey) this.key = null;
  }

  /** Whether this loaded preset has a confirmed metronome change without a confirmed save. */
  isDirty(presetKey: string): boolean {
    return !!presetKey && this.key === presetKey;
  }

  /** Drops the mark when a preset is discarded/loaded without saving it. */
  clear(): void {
    this.key = null;
  }
}

/** One page-owned mark, matching the page's single loaded preset. */
export const metronomeDirtyState = new MetronomeDirtyState();
