// The DemoSessionService TonePort surface for a ToneSession: choose/cancel return page messages
// and status is always the serialisable snapshot.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { notice, toneMessage } from "../session/messages";
import type { TonePort } from "../session/types";
import type { ToneSession, ToneStatus } from "./session";

export class ToneSessionPort implements TonePort {
  /** Initializes the ToneSessionPort instance and its dependencies. */
  constructor(private readonly session: ToneSession) {}

  /** Implements the `choose` operation. */
  choose(): ServerMessage[] {
    const started = this.session.choose();
    const status = this.session.status;
    if (started) return [toneMessage(status)];
    return [...notice(status.error || "TONE3000 could not be started."), toneMessage(status)];
  }

  /** Implements the `cancel` operation. */
  cancel(): ServerMessage[] {
    this.session.cancel();
    return [toneMessage(this.session.status)];
  }

  /** Returns the status value. */
  get status(): ToneStatus {
    return this.session.status;
  }
}
