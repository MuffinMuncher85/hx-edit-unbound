// Binds the live TONE3000 selection, tray port and preview lifecycle to each opened hardware session.

import type { LiveSessionService } from "../../domain/backend/live";
import { notice } from "../../domain/backend/session/messages";
import type { LiveToneHost } from "./LiveToneHost";
import type { LiveSlotService } from "./LiveSlotService";
import { ToneTrayService } from "./ToneTrayService";

/** Owns the tray port and the settled-selection subscription for one live tone host. */
export class LiveToneTrayBinding {
  private tray: ToneTrayService | null = null;
  private session: LiveSessionService | null = null;
  private stopStatus: (() => void) | null = null;

  constructor(private readonly tone: LiveToneHost) {
    this.subscribe();
  }

  /** Subscribes once per opened tone host so a settled selection can be audited by the current tray. */
  private subscribe(): void {
    this.stopStatus?.();
    this.stopStatus = this.tone.port.subscribe?.((status) => this.settled(status)) ?? null;
  }

  /** Binds a newly opened hardware session and restores the last selection without starting another preview. */
  attach(session: LiveSessionService, slots: LiveSlotService): void {
    const tray = new ToneTrayService(slots);
    session.ports.tray = tray;
    this.session = session;
    this.tray = tray;
    tray.restore(this.tone.port.status);
  }

  /** Ends any preview owned by the closed session before its USB hardware is released. */
  detach(slots: LiveSlotService | null): void {
    if (slots?.preview) slots.endPreview();
    this.session = null;
    this.tray = null;
  }

  /** Releases the status listener when the whole live host closes. */
  close(): void {
    this.stopStatus?.();
    this.stopStatus = null;
    this.session = null;
    this.tray = null;
  }

  /** Routes a settled selection to the current tray and queues its messages on the active session. */
  private settled(status: Record<string, unknown>): void {
    const tray = this.tray;
    if (!tray) return;
    void tray.selectionSettled(status).then(
      (messages) => this.session?.push(...messages),
      (error) => this.session?.push(...notice(`The TONE3000 preview could not start: ${errorText(error)}`)),
    );
  }
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
